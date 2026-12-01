#include "sort_window.hpp"

#include "bar_canvas.hpp"
#include "sort_worker.hpp"

#include <QFormLayout>
#include <QHBoxLayout>
#include <QLabel>
#include <QListWidget>
#include <QPushButton>
#include <QSpinBox>
#include <QVBoxLayout>

#include <algorithm>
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

}  // namespace

SortWindow::SortWindow(std::optional<std::uint32_t> seed, QWidget* parent)
    : QWidget(parent),
      algorithms_(new QListWidget),
      columns_(new QSpinBox),
      delay_(new QSpinBox),
      action_(new QPushButton),
      comparisons_(counterLabel("comparisonsValue")),
      swaps_(counterLabel("swapsValue")),
      status_(new QLabel),
      canvas_(new BarCanvas),
      rng_(seed ? *seed : freshSeed())
{
    setWindowTitle(tr("Sorting Visualization"));

    algorithms_->setObjectName(QStringLiteral("algorithmList"));
    for (const sortvis::AlgorithmInfo& info : sortvis::kAlgorithms)
        algorithms_->addItem(QString::fromUtf8(info.title.data(), static_cast<int>(info.title.size())));
    algorithms_->setCurrentRow(0);
    algorithms_->setSelectionMode(QAbstractItemView::SingleSelection);
    algorithms_->setMaximumWidth(200);

    columns_->setObjectName(QStringLiteral("columnsSpin"));
    columns_->setRange(kMinColumns, kMaxColumns);
    columns_->setSingleStep(10);
    columns_->setValue(100);

    delay_->setObjectName(QStringLiteral("delaySpin"));
    delay_->setRange(0, kMaxDelayMs);
    delay_->setValue(2);
    delay_->setSuffix(tr(" ms"));
    delay_->setToolTip(tr("Pause after every comparison"));

    action_->setObjectName(QStringLiteral("actionButton"));
    status_->setObjectName(QStringLiteral("statusLabel"));
    canvas_->setObjectName(QStringLiteral("barCanvas"));

    auto* settings = new QFormLayout;
    settings->addRow(tr("Columns"), columns_);
    settings->addRow(tr("Delay"), delay_);

    auto* panel = new QVBoxLayout;
    panel->addWidget(new QLabel(tr("Algorithm")));
    panel->addWidget(algorithms_, 1);
    panel->addLayout(settings);
    panel->addWidget(action_);

    auto* counters = new QHBoxLayout;
    counters->addWidget(new QLabel(tr("Comparisons:")));
    counters->addWidget(comparisons_);
    counters->addSpacing(12);
    counters->addWidget(new QLabel(tr("Swaps:")));
    counters->addWidget(swaps_);
    counters->addStretch(1);
    counters->addWidget(status_);

    auto* stage = new QVBoxLayout;
    stage->addLayout(counters);
    stage->addWidget(canvas_, 1);

    auto* root = new QHBoxLayout(this);
    root->addLayout(panel);
    root->addLayout(stage, 1);

    connect(action_, &QPushButton::clicked, this, &SortWindow::onAction);
    connect(columns_, QOverload<int>::of(&QSpinBox::valueChanged), this, [this] {
        if (phase_ != Phase::Sorting)
            reshuffle();
    });
    connect(delay_, QOverload<int>::of(&QSpinBox::valueChanged), this, [this](int ms) {
        if (worker_)
            worker_->setDelay(ms);
    });
    connect(algorithms_, &QListWidget::currentRowChanged, this, [this] {
        if (phase_ == Phase::Finished || phase_ == Phase::Cancelled)
            reshuffle();
    });

    frameTimer_.setInterval(kFrameMs);
    connect(&frameTimer_, &QTimer::timeout, this, &SortWindow::onFrame);

    reshuffle();
}

SortWindow::~SortWindow() = default;  // the worker's destructor stops and joins its thread

sortvis::Algorithm SortWindow::algorithm() const
{
    const int row = std::max(0, algorithms_->currentRow());
    return sortvis::kAlgorithms[static_cast<std::size_t>(row)].algorithm;
}

void SortWindow::setAlgorithm(sortvis::Algorithm algorithm)
{
    for (std::size_t row = 0; row < sortvis::kAlgorithms.size(); ++row)
        if (sortvis::kAlgorithms[row].algorithm == algorithm)
            algorithms_->setCurrentRow(static_cast<int>(row));
}

void SortWindow::setColumnCount(int columns)
{
    columns_->setValue(columns);
}

void SortWindow::setDelay(int milliseconds)
{
    delay_->setValue(milliseconds);
}

void SortWindow::reshuffle()
{
    if (phase_ == Phase::Sorting)
        cancelSort();
    frameTimer_.stop();  // also ends a green sweep still in progress
    std::vector<double> values = sortvis::rampHeights(static_cast<std::size_t>(columns_->value()));
    std::shuffle(values.begin(), values.end(), rng_);
    canvas_->setValues(std::move(values));
    canvas_->clearHighlight();
    canvas_->setSettled(0);
    showCounters(0, 0);
    setPhase(Phase::Ready);
}

void SortWindow::startSort()
{
    if (phase_ != Phase::Ready)
        return;
    worker_ = std::make_unique<SortWorker>(algorithm(), canvas_->values(), delay_->value());
    showCounters(0, 0);
    setPhase(Phase::Sorting);
    worker_->start();
    frameTimer_.start();
}

void SortWindow::cancelSort()
{
    if (phase_ != Phase::Sorting || !worker_)
        return;
    worker_->stop();
    finishSort();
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
    if (worker_) {
        SortWorker::Snapshot snapshot = worker_->snapshot();
        canvas_->setValues(std::move(snapshot.values));
        canvas_->setHighlight(snapshot.first, snapshot.second, snapshot.lastWasSwap);
        showCounters(snapshot.comparisons, snapshot.swaps);
        if (worker_->isFinished())
            finishSort();
        return;
    }
    if (phase_ != Phase::Finished) {
        frameTimer_.stop();
        return;
    }
    // Sweep green over the sorted columns, then stop redrawing.
    const int total = static_cast<int>(canvas_->values().size());
    canvas_->setSettled(canvas_->settled() + sweepStep_);
    if (canvas_->settled() >= total) {
        frameTimer_.stop();
        emit sortSettled();
    }
}

// Joins the worker (it has ended or has been told to stop) and shows its final state.
void SortWindow::finishSort()
{
    worker_->wait();
    SortWorker::Snapshot last = worker_->snapshot();
    const bool completed = worker_->completed();
    worker_.reset();

    canvas_->setValues(std::move(last.values));
    canvas_->clearHighlight();
    showCounters(last.comparisons, last.swaps);
    if (completed) {
        const int total = static_cast<int>(canvas_->values().size());
        sweepStep_ = std::max(1, (total + kSweepFrames - 1) / kSweepFrames);
        setPhase(Phase::Finished);  // the frame timer keeps running for the sweep
    } else {
        frameTimer_.stop();
        setPhase(Phase::Cancelled);
    }
}

void SortWindow::setPhase(Phase phase)
{
    phase_ = phase;
    const bool sorting = phase == Phase::Sorting;
    algorithms_->setEnabled(!sorting);
    columns_->setEnabled(!sorting);
    switch (phase) {
    case Phase::Ready:
        action_->setText(tr("Sort"));
        status_->setText(tr("Ready"));
        break;
    case Phase::Sorting:
        action_->setText(tr("Cancel"));
        status_->setText(tr("Sorting"));
        break;
    case Phase::Finished:
        action_->setText(tr("Shuffle"));
        status_->setText(tr("Sorted"));
        break;
    case Phase::Cancelled:
        action_->setText(tr("Shuffle"));
        status_->setText(tr("Cancelled"));
        break;
    }
}

void SortWindow::showCounters(std::uint64_t comparisons, std::uint64_t swaps)
{
    comparisons_->setText(QString::number(comparisons));
    swaps_->setText(QString::number(swaps));
}
