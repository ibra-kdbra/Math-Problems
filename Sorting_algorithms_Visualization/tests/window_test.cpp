// Drives the real window with Qt Test on the offscreen platform (ctest sets QT_QPA_PLATFORM).

#include "bar_canvas.hpp"
#include "sort_algorithms.hpp"
#include "sort_window.hpp"

#include <QElapsedTimer>
#include <QLabel>
#include <QListWidget>
#include <QPushButton>
#include <QSignalSpy>
#include <QSpinBox>
#include <QtTest>

#include <algorithm>
#include <cstdint>
#include <memory>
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
    };

    static Parts partsOf(SortWindow& w)
    {
        return {w.findChild<QListWidget*>(QStringLiteral("algorithmList")),
                w.findChild<QSpinBox*>(QStringLiteral("columnsSpin")),
                w.findChild<QSpinBox*>(QStringLiteral("delaySpin")),
                w.findChild<QPushButton*>(QStringLiteral("actionButton")),
                w.findChild<QLabel*>(QStringLiteral("comparisonsValue")),
                w.findChild<QLabel*>(QStringLiteral("swapsValue"))};
    }

private slots:
    void opensReadyWithShuffledColumns()
    {
        SortWindow w(1u);
        w.show();
        const Parts p = partsOf(w);
        QVERIFY(p.list && p.columns && p.delay && p.action && p.comparisons && p.swaps);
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
