// Drives the real window with Qt Test on the offscreen platform (ctest sets QT_QPA_PLATFORM).

#include "bar_canvas.hpp"
#include "sort_algorithms.hpp"
#include "sort_window.hpp"

#include <QCheckBox>
#include <QComboBox>
#include <QElapsedTimer>
#include <QLabel>
#include <QListWidget>
#include <QPushButton>
#include <QSignalSpy>
#include <QSlider>
#include <QSpinBox>
#include <QtTest>

#include <algorithm>
#include <cstdint>
#include <memory>
#include <set>
#include <vector>

namespace {

std::uint64_t inversions(const std::vector<double>& v)
{
    std::uint64_t count = 0;
    for (std::size_t i = 0; i < v.size(); ++i)
        for (std::size_t j = i + 1; j < v.size(); ++j)
            count += v[j] < v[i] ? 1 : 0;
    return count;
}

bool isShuffledStaircase(const std::vector<double>& values, int n)
{
    const std::vector<double> ramp = sortvis::rampHeights(static_cast<std::size_t>(n));
    return values.size() == ramp.size() && std::is_permutation(values.begin(), values.end(), ramp.begin());
}

struct Counter {
    std::uint64_t comparisons = 0;
    std::uint64_t swaps = 0;
    void compared(std::size_t, std::size_t) { ++comparisons; }
    void swapped(std::size_t, std::size_t) { ++swaps; }
};

}  // namespace

class WindowTest : public QObject {
    Q_OBJECT

private:
    struct Parts {
        QListWidget* list;
        QSpinBox* columns;
        QSpinBox* delay;
        QPushButton* action;
        QLabel* comparisons;
        QLabel* swaps;
        QLabel* accesses;
        QComboBox* order;
        QSlider* speed;
        QPushButton* pause;
        QPushButton* step;
        QCheckBox* colours;
    };

    static Parts partsOf(SortWindow& w)
    {
        return {w.findChild<QListWidget*>(QStringLiteral("algorithmList")),
                w.findChild<QSpinBox*>(QStringLiteral("columnsSpin")),
                w.findChild<QSpinBox*>(QStringLiteral("delaySpin")),
                w.findChild<QPushButton*>(QStringLiteral("actionButton")),
                w.findChild<QLabel*>(QStringLiteral("comparisonsValue")),
                w.findChild<QLabel*>(QStringLiteral("swapsValue")),
                w.findChild<QLabel*>(QStringLiteral("accessesValue")),
                w.findChild<QComboBox*>(QStringLiteral("orderCombo")),
                w.findChild<QSlider*>(QStringLiteral("speedSlider")),
                w.findChild<QPushButton*>(QStringLiteral("pauseButton")),
                w.findChild<QPushButton*>(QStringLiteral("stepButton")),
                w.findChild<QCheckBox*>(QStringLiteral("colourCheck"))};
    }

private slots:
    void opensReadyWithShuffledColumns()
    {
        SortWindow w(1u);
        w.show();
        const Parts p = partsOf(w);
        QVERIFY(p.list && p.columns && p.delay && p.action && p.comparisons && p.swaps && p.accesses && p.order && p.speed &&
                p.pause && p.step && p.colours);
        QCOMPARE(p.order->count(), static_cast<int>(sortvis::kOrders.size()));
        QCOMPARE(w.phase(), SortWindow::Phase::Ready);
        QCOMPARE(p.list->count(), static_cast<int>(sortvis::kAlgorithms.size()));
        QCOMPARE(p.action->text(), QStringLiteral("Sort"));
        QVERIFY(isShuffledStaircase(w.canvas()->values(), p.columns->value()));
        QVERIFY(!std::is_sorted(w.canvas()->values().begin(), w.canvas()->values().end()));
    }

    void columnCountGivesOneBarPerColumn()
    {
        SortWindow w(2u);
        w.show();
        const Parts p = partsOf(w);
        for (int n : {10, 37, 51, 150, 300, 499, 500, 120}) {
            p.columns->setValue(n);
            QVERIFY2(isShuffledStaircase(w.canvas()->values(), n), qPrintable(QString::number(n)));
        }
        w.setColumnCount(5000);  // clamped by the spin box
        QCOMPARE(static_cast<int>(w.canvas()->values().size()), SortWindow::kMaxColumns);
    }

    void pacedBubbleSortCountsEveryStep()
    {
        SortWindow w(3u);
        w.show();
        const Parts p = partsOf(w);
        p.list->setCurrentRow(0);  // Bubble Sort
        p.columns->setValue(40);
        p.delay->setValue(1);
        const std::uint64_t n = 40;
        const std::uint64_t expectedSwaps = inversions(w.canvas()->values());

        QSignalSpy settled(&w, &SortWindow::sortSettled);
        p.action->click();
        QCOMPARE(w.phase(), SortWindow::Phase::Sorting);
        QCOMPARE(p.action->text(), QStringLiteral("Cancel"));
        QVERIFY(!p.columns->isEnabled() && !p.list->isEnabled());
        QTRY_VERIFY_WITH_TIMEOUT(w.phase() == SortWindow::Phase::Finished, 60000);

        const std::vector<double>& values = w.canvas()->values();
        QVERIFY(std::is_sorted(values.begin(), values.end()));
        QCOMPARE(p.comparisons->text().toULongLong(), n * (n - 1));
        QCOMPARE(p.swaps->text().toULongLong(), expectedSwaps);
        QCOMPARE(p.action->text(), QStringLiteral("Shuffle"));

        QVERIFY(settled.count() == 1 || settled.wait(5000));
        QCOMPARE(w.canvas()->settled(), 40);

        p.action->click();  // Shuffle
        QCOMPARE(w.phase(), SortWindow::Phase::Ready);
        QCOMPARE(p.comparisons->text(), QStringLiteral("0"));
        QVERIFY(isShuffledStaircase(w.canvas()->values(), 40));
    }

    void everyAlgorithmShowsItsOwnCounts()
    {
        SortWindow w(4u);
        w.show();
        const Parts p = partsOf(w);
        p.columns->setValue(200);
        p.delay->setValue(0);
        for (const sortvis::AlgorithmInfo& info : sortvis::kAlgorithms) {
            w.setAlgorithm(info.algorithm);
            if (w.phase() != SortWindow::Phase::Ready)
                w.reshuffle();
            std::vector<double> copy = w.canvas()->values();
            Counter expected;
            sortvis::sortWith(info.algorithm, copy, expected);

            w.startSort();
            QTRY_VERIFY_WITH_TIMEOUT(w.phase() == SortWindow::Phase::Finished, 30000);
            QVERIFY(w.canvas()->values() == copy);
            QCOMPARE(p.comparisons->text().toULongLong(), static_cast<qulonglong>(expected.comparisons));
            QCOMPARE(p.swaps->text().toULongLong(), static_cast<qulonglong>(expected.swaps));
        }
    }

    void delayChangesWhileSorting()
    {
        SortWindow w(5u);
        w.show();
        const Parts p = partsOf(w);
        p.columns->setValue(60);
        p.delay->setValue(SortWindow::kMaxDelayMs);
        w.startSort();
        QTest::qWait(200);
        QVERIFY(p.comparisons->text().toULongLong() < 20);  // about 4 at 50 ms each
        p.delay->setValue(0);
        QTRY_VERIFY_WITH_TIMEOUT(w.phase() == SortWindow::Phase::Finished, 10000);
    }

    void cancelStopsPromptly()
    {
        SortWindow w(6u);
        w.show();
        const Parts p = partsOf(w);
        w.setAlgorithm(sortvis::Algorithm::Quick);
        p.columns->setValue(500);
        p.delay->setValue(SortWindow::kMaxDelayMs);
        p.action->click();
        QTest::qWait(150);
        QCOMPARE(p.action->text(), QStringLiteral("Cancel"));

        QElapsedTimer clock;
        clock.start();
        p.action->click();  // Cancel: interrupts the 50 ms pause and joins the thread
        QVERIFY(clock.elapsed() < 1000);
        QCOMPARE(w.phase(), SortWindow::Phase::Cancelled);
        QCOMPARE(p.action->text(), QStringLiteral("Shuffle"));
        QVERIFY(p.columns->isEnabled());
        QVERIFY(isShuffledStaircase(w.canvas()->values(), 500));
        QVERIFY(p.comparisons->text().toULongLong() > 0);

        p.action->click();
        QCOMPARE(w.phase(), SortWindow::Phase::Ready);
        QCOMPARE(static_cast<int>(w.canvas()->values().size()), 500);
    }

    void closingWhileSortingJoinsTheWorker()
    {
        auto w = std::make_unique<SortWindow>(7u);
        w->show();
        w->setDelay(SortWindow::kMaxDelayMs);
        w->startSort();
        QTest::qWait(100);
        QElapsedTimer clock;
        clock.start();
        w.reset();
        QVERIFY(clock.elapsed() < 1000);
    }


    void speedSliderAndDelayAgree()
    {
        // The mapping: 100 is the fastest (no pause), 0 the slowest (the maximum delay).
        QCOMPARE(SortWindow::delayForSpeed(100), 0);
        QCOMPARE(SortWindow::delayForSpeed(0), SortWindow::kMaxDelayMs);
        int previous = SortWindow::kMaxDelayMs + 1;
        for (int speed = 0; speed <= 100; ++speed) {
            const int delay = SortWindow::delayForSpeed(speed);
            QVERIFY2(delay <= previous, qPrintable(QString::number(speed)));  // never slower at a higher speed
            previous = delay;
        }
        for (int delay = 0; delay <= SortWindow::kMaxDelayMs; ++delay)
            QCOMPARE(SortWindow::delayForSpeed(SortWindow::speedForDelay(delay)), delay);

        SortWindow w(11u);
        const Parts p = partsOf(w);
        p.speed->setValue(100);
        QCOMPARE(p.delay->value(), 0);
        p.speed->setValue(0);
        QCOMPARE(p.delay->value(), SortWindow::kMaxDelayMs);
        p.delay->setValue(10);
        QCOMPARE(p.speed->value(), SortWindow::speedForDelay(10));
        w.setDelay(0);
        QCOMPARE(p.speed->value(), 100);
    }

    void initialOrderArrangesTheColumns()
    {
        SortWindow w(12u);
        const Parts p = partsOf(w);
        p.columns->setValue(60);
        w.setOrder(sortvis::Order::Sorted);
        QVERIFY(std::is_sorted(w.canvas()->values().begin(), w.canvas()->values().end()));
        w.setOrder(sortvis::Order::Reversed);
        QVERIFY(std::is_sorted(w.canvas()->values().rbegin(), w.canvas()->values().rend()));
        w.setOrder(sortvis::Order::FewUnique);
        const std::vector<double>& few = w.canvas()->values();
        QCOMPARE(std::set<double>(few.begin(), few.end()).size(), sortvis::kFewUniqueLevels);
        w.setOrder(sortvis::Order::NearlySorted);
        QVERIFY(inversions(w.canvas()->values()) < 60);
        QCOMPARE(w.order(), sortvis::Order::NearlySorted);
        w.setOrder(sortvis::Order::Random);
        QVERIFY(isShuffledStaircase(w.canvas()->values(), 60));
        QCOMPARE(p.order->currentIndex(), 0);
    }

    void aSortedRowSortsWithoutSwaps()
    {
        SortWindow w(13u);
        const Parts p = partsOf(w);
        w.setOrder(sortvis::Order::Sorted);
        w.setAlgorithm(sortvis::Algorithm::Insertion);
        p.columns->setValue(50);
        w.setDelay(0);
        w.startSort();
        QTRY_VERIFY_WITH_TIMEOUT(w.phase() == SortWindow::Phase::Finished, 10000);
        QCOMPARE(p.swaps->text(), QStringLiteral("0"));
        QCOMPARE(p.comparisons->text(), QStringLiteral("49"));
        QCOMPARE(p.accesses->text(), QStringLiteral("98"));  // two reads per comparison
    }

    void accessesCountReadsAndWrites()
    {
        SortWindow w(14u);
        const Parts p = partsOf(w);
        p.columns->setValue(80);
        w.setDelay(0);
        w.startSort();
        QTRY_VERIFY_WITH_TIMEOUT(w.phase() == SortWindow::Phase::Finished, 10000);
        QCOMPARE(p.accesses->text().toULongLong(), 2 * p.comparisons->text().toULongLong() + 4 * p.swaps->text().toULongLong());
    }

    void pausingHoldsTheSortAndStepsAdvanceIt()
    {
        SortWindow w(15u);
        const Parts p = partsOf(w);
        w.setAlgorithm(sortvis::Algorithm::Bubble);
        p.columns->setValue(30);
        w.setDelay(0);
        w.setPaused(true);  // before the start: the sort starts paused
        QVERIFY(w.paused());
        w.startSort();
        QCOMPARE(w.phase(), SortWindow::Phase::Sorting);
        const auto steps = [&] { return p.comparisons->text().toULongLong() + p.swaps->text().toULongLong(); };
        QTRY_COMPARE_WITH_TIMEOUT(steps(), 1u, 2000);  // the first comparison was made, then it waits
        QTest::qWait(150);
        QCOMPARE(steps(), 1u);
        for (std::uint64_t k = 2; k <= 9; ++k) {
            p.step->click();
            QTRY_COMPARE_WITH_TIMEOUT(steps(), k, 2000);
        }
        QTest::qWait(100);
        QCOMPARE(steps(), 9u);  // exactly one step per click
        QCOMPARE(p.pause->text(), QStringLiteral("Resume"));

        w.setPaused(false);
        QCOMPARE(p.pause->text(), QStringLiteral("Pause"));
        QTRY_VERIFY_WITH_TIMEOUT(w.phase() == SortWindow::Phase::Finished, 10000);
        QVERIFY(std::is_sorted(w.canvas()->values().begin(), w.canvas()->values().end()));
        QVERIFY(!w.paused());  // a finished sort leaves the pause button released
    }

    void stepFromReadyStartsPausedAndShowsTheFirstComparison()
    {
        SortWindow w(16u);
        const Parts p = partsOf(w);
        p.columns->setValue(20);
        w.setDelay(0);
        p.step->click();
        QCOMPARE(w.phase(), SortWindow::Phase::Sorting);
        QVERIFY(w.paused());
        QTRY_COMPARE_WITH_TIMEOUT(p.comparisons->text(), QStringLiteral("1"), 2000);
        QCOMPARE(p.swaps->text(), QStringLiteral("0"));
        QTest::qWait(100);
        QCOMPARE(p.comparisons->text(), QStringLiteral("1"));
        QVERIFY(p.step->isEnabled());
        w.cancelSort();
        QCOMPARE(w.phase(), SortWindow::Phase::Cancelled);
        QVERIFY(!p.step->isEnabled());  // nothing to step after a cancel
    }

    void cancellingAPausedSortReturnsPromptly()
    {
        SortWindow w(17u);
        const Parts p = partsOf(w);
        p.columns->setValue(100);
        w.setPaused(true);
        w.startSort();
        QTRY_VERIFY_WITH_TIMEOUT(p.comparisons->text().toULongLong() == 1, 2000);
        QElapsedTimer clock;
        clock.start();
        p.action->click();  // Cancel
        QVERIFY(clock.elapsed() < 1000);
        QCOMPARE(w.phase(), SortWindow::Phase::Cancelled);
    }

    void keyboardShortcutsDriveTheSort()
    {
        SortWindow w(18u);
        const Parts p = partsOf(w);
        p.columns->setValue(40);
        w.setDelay(0);
        w.show();
        QVERIFY(QTest::qWaitForWindowActive(&w));
        QTest::keyClick(&w, Qt::Key_N);  // step from Ready: starts paused
        QCOMPARE(w.phase(), SortWindow::Phase::Sorting);
        QVERIFY(w.paused());
        QTest::keyClick(&w, Qt::Key_Space);  // resume
        QVERIFY(!w.paused());
        QTRY_VERIFY_WITH_TIMEOUT(w.phase() == SortWindow::Phase::Finished, 10000);
        QTest::keyClick(&w, Qt::Key_R);  // shuffle
        QCOMPARE(w.phase(), SortWindow::Phase::Ready);
        const int before = p.speed->value();
        QTest::keyClick(&w, Qt::Key_Minus);
        QCOMPARE(p.speed->value(), before - 5);
        QTest::keyClick(&w, Qt::Key_Plus);
        QCOMPARE(p.speed->value(), before);
        QTest::keyClick(&w, Qt::Key_Space);  // start
        QCOMPARE(w.phase(), SortWindow::Phase::Sorting);
        QTest::keyClick(&w, Qt::Key_Escape);  // cancel
        QCOMPARE(w.phase(), SortWindow::Phase::Cancelled);
    }

    void highlightedBarsGlowAndFade()
    {
        BarCanvas canvas;
        canvas.resize(400, 200);
        canvas.setValues({0.25, 0.5, 0.75, 1.0});
        canvas.setHighlight(1, 2, false);
        const auto near = [](const QColor& a, const QColor& b) {
            return std::abs(a.red() - b.red()) <= 1 && std::abs(a.green() - b.green()) <= 1 && std::abs(a.blue() - b.blue()) <= 1;
        };
        QVERIFY(near(canvas.colourOfBar(1), BarCanvas::kCompared));
        QVERIFY(near(canvas.colourOfBar(2), BarCanvas::kCompared));
        QCOMPARE(canvas.colourOfBar(0), BarCanvas::kBar);
        canvas.setHighlight(0, 3, true);
        QVERIFY(near(canvas.colourOfBar(0), BarCanvas::kSwapped));
        // Fading: halfway colours between the bar colour and the highlight, then the bar colour again.
        QVERIFY(canvas.tick(0.12));
        const QColor half = canvas.colourOfBar(1);
        QVERIFY(half != BarCanvas::kCompared && half != BarCanvas::kBar);
        for (int i = 0; i < 40 && canvas.tick(0.05); ++i) {
        }
        QCOMPARE(canvas.colourOfBar(1), BarCanvas::kBar);
        QCOMPARE(canvas.colourOfBar(0), BarCanvas::kBar);
        QVERIFY(!canvas.tick(0.05));  // idle once everything has faded
        // Settled bars are green whatever happens to them.
        canvas.setSettled(2);
        canvas.setHighlight(0, 1, true);
        QCOMPARE(canvas.colourOfBar(0), BarCanvas::kSettled);
    }

    void barsSlideToTheirNewHeights()
    {
        BarCanvas canvas;
        canvas.setValues({0.2, 0.4, 0.6, 0.8});
        QCOMPARE(canvas.shownValues(), canvas.values());
        canvas.setValues({0.8, 0.4, 0.6, 0.2});  // an exchange of the outer bars
        QVERIFY(canvas.shownValues()[0] < 0.3);  // still near the old height
        QVERIFY(canvas.tick(0.02));
        QVERIFY(canvas.shownValues()[0] > 0.2 && canvas.shownValues()[0] < 0.8);  // on its way
        for (int i = 0; i < 100 && canvas.tick(0.02); ++i) {
        }
        QCOMPARE(canvas.shownValues(), canvas.values());
        // With animation off the heights jump at once.
        canvas.setAnimated(false);
        canvas.setValues({0.1, 0.4, 0.6, 0.9});
        QCOMPARE(canvas.shownValues(), canvas.values());
        QVERIFY(!canvas.tick(0.02));
    }

    void colouringByHeightGivesDistinctColours()
    {
        SortWindow w(19u);
        const Parts p = partsOf(w);
        p.columns->setValue(50);
        w.setOrder(sortvis::Order::Sorted);
        QCOMPARE(w.canvas()->colourOfBar(0), BarCanvas::kBar);
        QCOMPARE(w.canvas()->colourOfBar(49), BarCanvas::kBar);
        p.colours->setChecked(true);
        QCOMPARE(w.canvas()->colourMode(), BarCanvas::ColourMode::Height);
        QVERIFY(w.canvas()->colourOfBar(0) != w.canvas()->colourOfBar(49));
        QVERIFY(w.canvas()->colourOfBar(0) != BarCanvas::kBar);
        w.setColourByHeight(false);
        QVERIFY(!p.colours->isChecked());
        QCOMPARE(w.canvas()->colourMode(), BarCanvas::ColourMode::Single);
    }

    void barsAreCrispAtEveryScale()
    {
        // Every column count gives bars of whole pixels: left and right edges are not blended.
        BarCanvas canvas;
        canvas.resize(517, 301);  // not a multiple of any column count
        for (int n : {10, 37, 100, 333, 500}) {
            std::vector<double> v(static_cast<std::size_t>(n), 1.0);
            canvas.setValues(v);
            const QImage image = canvas.grab().toImage();
            for (int y : {canvas.height() - 2}) {
                for (int x = 0; x < image.width(); ++x) {
                    const QColor c = image.pixelColor(x, y);
                    QVERIFY2(c == BarCanvas::kBar || c == BarCanvas::kBackground, qPrintable(QStringLiteral("n=%1 x=%2").arg(n).arg(x)));
                }
            }
        }
    }

    void finishedColumnsArePaintedGreen()
    {
        SortWindow w(8u);
        w.resize(640, 360);
        w.show();
        w.setColumnCount(20);
        w.setDelay(0);
        QSignalSpy settled(&w, &SortWindow::sortSettled);

        BarCanvas* canvas = w.canvas();
        QImage before = canvas->grab().toImage();
        QCOMPARE(QColor(before.pixel(2, before.height() - 2)), BarCanvas::kBar);
        QCOMPARE(QColor(before.pixel(2, 2)), BarCanvas::kBackground);

        w.startSort();
        QVERIFY(settled.wait(10000));
        QImage after = canvas->grab().toImage();
        // The tallest bar, at the right edge, reaches almost to the top once sorted.
        QCOMPARE(QColor(after.pixel(after.width() - 4, after.height() - 2)), BarCanvas::kSettled);
        QCOMPARE(QColor(after.pixel(after.width() - 4, 12)), BarCanvas::kSettled);
        QCOMPARE(QColor(after.pixel(2, 12)), BarCanvas::kBackground);
    }
};

QTEST_MAIN(WindowTest)
#include "window_test.moc"
