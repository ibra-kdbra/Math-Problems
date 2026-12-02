#include "sort_window.hpp"

#include "bar_canvas.hpp"
#include "sort_worker.hpp"

#include <QCheckBox>
#include <QComboBox>
#include <QFormLayout>
#include <QHBoxLayout>
#include <QLabel>
#include <QListWidget>
#include <QPushButton>
#include <QShortcut>
#include <QSignalBlocker>
#include <QSlider>
#include <QSpinBox>
#include <QVBoxLayout>

#include <algorithm>
#include <cmath>
#include <utility>

namespace {

constexpr int kFrameMs = 16;      // about 60 redraws per second
constexpr int kSweepFrames = 45;  // the green sweep takes about 0.75 s

std::uint32_t freshSeed()
{
    std::random_device device;
    return device();
}

QLabel* counterLabel(const char* objectName)
{
    auto* label = new QLabel(QStringLiteral("0"));
    label->setObjectName(QString::fromLatin1(objectName));
    label->setMinimumWidth(80);
    label->setTextInteractionFlags(Qt::TextSelectableByMouse);
    return label;
}

QString text(std::string_view view)
{
    return QString::fromUtf8(view.data(), static_cast<int>(view.size()));
}

}  // namespace

int SortWindow::delayForSpeed(int speed)
{
    const double slow = (100 - std::clamp(speed, 0, 100)) / 100.0;
    return static_cast<int>(std::lround(kMaxDelayMs * slow * slow));
}

int SortWindow::speedForDelay(int delayMs)
{
    const double ratio = std::clamp(delayMs, 0, kMaxDelayMs) / static_cast<double>(kMaxDelayMs);
    return static_cast<int>(std::lround(100.0 * (1.0 - std::sqrt(ratio))));
}

SortWindow::SortWindow(std::optional<std::uint32_t> seed, QWidget* parent)
    : QWidget(parent),
      algorithms_(new QListWidget),
      summary_(new QLabel),
      order_(new QComboBox),
      columns_(new QSpinBox),
      delay_(new QSpinBox),
      speed_(new QSlider(Qt::Horizontal)),
      action_(new QPushButton),
      pause_(new QPushButton(tr("Pause"))),
      step_(new QPushButton(tr("Step"))),
      colours_(new QCheckBox(tr("Colour by height"))),
      animate_(new QCheckBox(tr("Smooth animation"))),
      comparisons_(counterLabel("comparisonsValue")),
      swaps_(counterLabel("swapsValue")),
      accesses_(counterLabel("accessesValue")),
      status_(new QLabel),
      canvas_(new BarCanvas),
      rng_(seed ? *seed : freshSeed())
{
    setWindowTitle(tr("Sorting Visualization"));

    algorithms_->setObjectName(QStringLiteral("algorithmList"));
    algorithms_->setAccessibleName(tr("Algorithm"));
    for (const sortvis::AlgorithmInfo& info : sortvis::kAlgorithms)
        algorithms_->addItem(text(info.title));
    algorithms_->setCurrentRow(0);
    algorithms_->setSelectionMode(QAbstractItemView::SingleSelection);
    algorithms_->setMaximumWidth(220);
    algorithms_->setMinimumHeight(60);

    summary_->setObjectName(QStringLiteral("summaryLabel"));
    summary_->setWordWrap(true);
    summary_->setMaximumWidth(220);
    summary_->setAlignment(Qt::AlignTop | Qt::AlignLeft);

    order_->setObjectName(QStringLiteral("orderCombo"));
    order_->setAccessibleName(tr("Initial order"));
    for (const sortvis::OrderInfo& info : sortvis::kOrders)
        order_->addItem(text(info.title));
    order_->setToolTip(tr("How the columns are arranged before the sort"));

    columns_->setObjectName(QStringLiteral("columnsSpin"));
    columns_->setRange(kMinColumns, kMaxColumns);
    columns_->setSingleStep(10);
    columns_->setValue(100);
    columns_->setToolTip(tr("Number of columns (the arrows step by 10)"));

    delay_->setObjectName(QStringLiteral("delaySpin"));
    delay_->setRange(0, kMaxDelayMs);
    delay_->setValue(2);
    delay_->setSuffix(tr(" ms"));
    delay_->setToolTip(tr("Pause after every comparison"));

    speed_->setObjectName(QStringLiteral("speedSlider"));
    speed_->setRange(0, 100);
    speed_->setValue(speedForDelay(delay_->value()));
    speed_->setAccessibleName(tr("Speed"));
    speed_->setToolTip(tr("Speed: slow on the left, fast on the right (+ and - keys)"));

    action_->setObjectName(QStringLiteral("actionButton"));
    pause_->setObjectName(QStringLiteral("pauseButton"));
    pause_->setCheckable(true);
    pause_->setToolTip(tr("Pause or resume the sort (Space)"));
    step_->setObjectName(QStringLiteral("stepButton"));
    step_->setToolTip(tr("Perform one step: a comparison or an exchange (N)"));
    colours_->setObjectName(QStringLiteral("colourCheck"));
    colours_->setToolTip(tr("Colour the columns by their height"));
    animate_->setObjectName(QStringLiteral("animateCheck"));
    animate_->setChecked(true);
    animate_->setToolTip(tr("Let columns slide and highlights fade"));
    status_->setObjectName(QStringLiteral("statusLabel"));
    canvas_->setObjectName(QStringLiteral("barCanvas"));
    canvas_->setAccessibleName(tr("Columns"));

    auto* speedRow = new QHBoxLayout;
    speedRow->addWidget(speed_, 1);
    speedRow->addWidget(delay_);

    auto* settings = new QFormLayout;
    settings->addRow(tr("Order"), order_);
    settings->addRow(tr("Columns"), columns_);
    settings->addRow(tr("Speed"), speedRow);

    auto* buttons = new QHBoxLayout;
    buttons->addWidget(pause_);
    buttons->addWidget(step_);

    auto* hint = new QLabel(tr("Space: start, pause  |  N: step  |  Esc: cancel  |  R: shuffle  |  + -: speed"));
    hint->setWordWrap(true);
    hint->setMaximumWidth(220);
    hint->setEnabled(false);

    auto* panel = new QVBoxLayout;
    panel->addWidget(new QLabel(tr("Algorithm")));
    panel->addWidget(algorithms_, 1);
    panel->addWidget(summary_);
    panel->addLayout(settings);
    panel->addWidget(action_);
    panel->addLayout(buttons);
    panel->addWidget(colours_);
    panel->addWidget(animate_);
    panel->addWidget(hint);

    auto* counters = new QHBoxLayout;
    counters->addWidget(new QLabel(tr("Comparisons:")));
    counters->addWidget(comparisons_);
    counters->addSpacing(12);
    counters->addWidget(new QLabel(tr("Swaps:")));
    counters->addWidget(swaps_);
    counters->addSpacing(12);
    counters->addWidget(new QLabel(tr("Array accesses:")));
    counters->addWidget(accesses_);
    counters->addStretch(1);
    counters->addWidget(status_);
    accesses_->setToolTip(tr("Reads and writes of the columns: 2 per comparison, 4 per swap"));

    auto* stage = new QVBoxLayout;
    stage->addLayout(counters);
    stage->addWidget(canvas_, 1);

    auto* root = new QHBoxLayout(this);
    root->addLayout(panel);
    root->addLayout(stage, 1);

    connect(action_, &QPushButton::clicked, this, &SortWindow::onAction);
    connect(pause_, &QPushButton::toggled, this, [this](bool paused) { setPaused(paused); });
    connect(step_, &QPushButton::clicked, this, &SortWindow::step);
    connect(columns_, QOverload<int>::of(&QSpinBox::valueChanged), this, [this] {
        if (phase_ != Phase::Sorting)
            reshuffle();
    });
    connect(order_, QOverload<int>::of(&QComboBox::currentIndexChanged), this, [this] {
        if (phase_ != Phase::Sorting)
            reshuffle();
    });
    connect(delay_, QOverload<int>::of(&QSpinBox::valueChanged), this, [this](int ms) {
        {
            const QSignalBlocker block(speed_);
            speed_->setValue(speedForDelay(ms));
        }
        if (worker_)
            worker_->setDelay(ms);
    });
    connect(speed_, &QSlider::valueChanged, this, [this](int speed) { delay_->setValue(delayForSpeed(speed)); });
    connect(algorithms_, &QListWidget::currentRowChanged, this, [this] {
        showAlgorithmSummary();
        if (phase_ == Phase::Finished || phase_ == Phase::Cancelled)
            reshuffle();
    });
    connect(colours_, &QCheckBox::toggled, this, &SortWindow::setColourByHeight);
    connect(animate_, &QCheckBox::toggled, canvas_, &BarCanvas::setAnimated);

    // Keyboard: the same actions as the buttons.
    auto shortcut = [this](const QKeySequence& keys, auto&& action) {
        auto* sc = new QShortcut(keys, this);
        sc->setContext(Qt::WindowShortcut);
        connect(sc, &QShortcut::activated, this, action);
    };
    shortcut(Qt::Key_Space, [this] {
        if (phase_ == Phase::Sorting)
            setPaused(!paused());
        else
            onAction();
    });
    shortcut(Qt::Key_N, [this] { step(); });
    shortcut(Qt::Key_Escape, [this] { cancelSort(); });
    shortcut(Qt::Key_R, [this] {
        if (phase_ != Phase::Sorting)
            reshuffle();
    });
    shortcut(Qt::Key_Plus, [this] { speed_->setValue(speed_->value() + 5); });
    shortcut(Qt::Key_Equal, [this] { speed_->setValue(speed_->value() + 5); });
    shortcut(Qt::Key_Minus, [this] { speed_->setValue(speed_->value() - 5); });

    frameTimer_.setInterval(kFrameMs);
    connect(&frameTimer_, &QTimer::timeout, this, &SortWindow::onFrame);

    showAlgorithmSummary();
    reshuffle();
}

SortWindow::~SortWindow() = default;  // the worker's destructor stops and joins its thread

sortvis::Algorithm SortWindow::algorithm() const
{
    const int row = std::max(0, algorithms_->currentRow());
    return sortvis::kAlgorithms[static_cast<std::size_t>(row)].algorithm;
}

sortvis::Order SortWindow::order() const
{
    const int index = std::max(0, order_->currentIndex());
    return sortvis::kOrders[static_cast<std::size_t>(index)].order;
}

bool SortWindow::paused() const
{
    return pause_->isChecked();
}

void SortWindow::setAlgorithm(sortvis::Algorithm algorithm)
{
    for (std::size_t row = 0; row < sortvis::kAlgorithms.size(); ++row)
        if (sortvis::kAlgorithms[row].algorithm == algorithm)
            algorithms_->setCurrentRow(static_cast<int>(row));
}

void SortWindow::setOrder(sortvis::Order order)
{
    for (std::size_t index = 0; index < sortvis::kOrders.size(); ++index)
        if (sortvis::kOrders[index].order == order)
            order_->setCurrentIndex(static_cast<int>(index));
}

void SortWindow::setColumnCount(int columns)
{
    columns_->setValue(columns);
}

void SortWindow::setDelay(int milliseconds)
{
    delay_->setValue(milliseconds);
}

void SortWindow::setColourByHeight(bool enabled)
{
    colours_->setChecked(enabled);
    canvas_->setColourMode(enabled ? BarCanvas::ColourMode::Height : BarCanvas::ColourMode::Single);
}

void SortWindow::showAlgorithmSummary()
{
    const int row = std::max(0, algorithms_->currentRow());
    summary_->setText(text(sortvis::kAlgorithms[static_cast<std::size_t>(row)].summary));
}

void SortWindow::reshuffle()
{
    if (phase_ == Phase::Sorting)
        cancelSort();
    frameTimer_.stop();  // also ends a green sweep still in progress
    sweeping_ = false;
    canvas_->setValues(sortvis::makeColumns(order(), static_cast<std::size_t>(columns_->value()), rng_));
    canvas_->clearHighlight();
    canvas_->setSettled(0);
    canvas_->snap();
    showCounters(0, 0);
    setPhase(Phase::Ready);
}

void SortWindow::startFrames()
{
    frameClock_.start();
    frameTimer_.start();
}

void SortWindow::startSort()
{
    if (phase_ != Phase::Ready)
        return;
    worker_ = std::make_unique<SortWorker>(algorithm(), canvas_->values(), delay_->value());
    worker_->setPaused(pause_->isChecked());
    showCounters(0, 0);
    setPhase(Phase::Sorting);
    worker_->start();
    startFrames();
}

void SortWindow::cancelSort()
{
    if (phase_ != Phase::Sorting || !worker_)
        return;
    worker_->stop();
    finishSort();
}

void SortWindow::setPaused(bool paused)
{
    if (phase_ == Phase::Finished || phase_ == Phase::Cancelled)
        return;
    if (pause_->isChecked() != paused) {
        const QSignalBlocker block(pause_);
        pause_->setChecked(paused);
    }
    pause_->setText(paused ? tr("Resume") : tr("Pause"));
    if (worker_)
        worker_->setPaused(paused);
    showStatus();
}

void SortWindow::step()
{
    if (phase_ == Phase::Ready) {
        setPaused(true);  // the first step shows the first comparison
        startSort();
        return;
    }
    if (phase_ == Phase::Sorting && worker_ && pause_->isChecked())
        worker_->step();
}

void SortWindow::onAction()
{
    switch (phase_) {
    case Phase::Ready:
        startSort();
        break;
    case Phase::Sorting:
        cancelSort();
        break;
    case Phase::Finished:
    case Phase::Cancelled:
        reshuffle();
        break;
    }
}

void SortWindow::onFrame()
{
    const double dt = std::clamp(frameClock_.restart() / 1000.0, 0.001, 0.1);
    const bool moving = canvas_->tick(dt);
    if (worker_) {
        SortWorker::Snapshot snapshot = worker_->snapshot();
        canvas_->setValues(std::move(snapshot.values));
        if (snapshot.first >= 0)
            canvas_->setHighlight(snapshot.first, snapshot.second, snapshot.lastWasSwap);
        showCounters(snapshot.comparisons, snapshot.swaps);
        if (worker_->isFinished())
            finishSort();
        return;
    }
    if (sweeping_) {
        // Sweep green over the sorted columns.
        const int total = static_cast<int>(canvas_->values().size());
        canvas_->setSettled(canvas_->settled() + sweepStep_);
        if (canvas_->settled() >= total)
            sweeping_ = false;
        return;
    }
    if (moving)
        return;  // let the bars finish sliding, then stop redrawing
    frameTimer_.stop();
    if (phase_ == Phase::Finished)
        emit sortSettled();
}

// Joins the worker (it has ended or has been told to stop) and shows its final state.
void SortWindow::finishSort()
{
    worker_->wait();
    SortWorker::Snapshot last = worker_->snapshot();
    const bool completed = worker_->completed();
    worker_.reset();

    canvas_->setValues(std::move(last.values));
    showCounters(last.comparisons, last.swaps);
    {
        const QSignalBlocker block(pause_);
        pause_->setChecked(false);
    }
    pause_->setText(tr("Pause"));
    if (completed) {
        const int total = static_cast<int>(canvas_->values().size());
        sweepStep_ = std::max(1, (total + kSweepFrames - 1) / kSweepFrames);
        sweeping_ = true;
        setPhase(Phase::Finished);  // the frame timer keeps running for the sweep
        startFrames();
    } else {
        canvas_->snap();
        frameTimer_.stop();
        setPhase(Phase::Cancelled);
    }
}

void SortWindow::showStatus()
{
    switch (phase_) {
    case Phase::Ready: status_->setText(paused() ? tr("Ready (will start paused)") : tr("Ready")); break;
    case Phase::Sorting: status_->setText(paused() ? tr("Paused") : tr("Sorting")); break;
    case Phase::Finished: status_->setText(tr("Sorted")); break;
    case Phase::Cancelled: status_->setText(tr("Cancelled")); break;
    }
}

void SortWindow::setPhase(Phase phase)
{
    phase_ = phase;
    const bool sorting = phase == Phase::Sorting;
    algorithms_->setEnabled(!sorting);
    columns_->setEnabled(!sorting);
    order_->setEnabled(!sorting);
    pause_->setEnabled(phase == Phase::Ready || sorting);
    step_->setEnabled(phase == Phase::Ready || sorting);
    switch (phase) {
    case Phase::Ready: action_->setText(tr("Sort")); break;
    case Phase::Sorting: action_->setText(tr("Cancel")); break;
    case Phase::Finished:
    case Phase::Cancelled: action_->setText(tr("Shuffle")); break;
    }
    showStatus();
}

void SortWindow::showCounters(std::uint64_t comparisons, std::uint64_t swaps)
{
    comparisons_->setText(QString::number(comparisons));
    swaps_->setText(QString::number(swaps));
    accesses_->setText(QString::number(2 * comparisons + 4 * swaps));
}
