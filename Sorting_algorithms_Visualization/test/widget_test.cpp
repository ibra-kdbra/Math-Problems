// Window test (Qt Test, offscreen platform): changing the column count keeps exactly one item per column,
// and a bubble sort ends with sorted columns, n(n-1) comparisons and one swap per inversion.

#include <QtTest>
#include <QtWidgets>

#include <algorithm>
#include <vector>

#include "include/visualization.h"

class WidgetTest : public QObject
{
    Q_OBJECT

private:
    // Column heights ordered by their position on the screen
    static std::vector<double> columnHeights(QGraphicsScene* scene)
    {
        QList<QGraphicsItem*> items = scene->items();
        std::sort(items.begin(), items.end(), [](QGraphicsItem* a, QGraphicsItem* b) {
            return a->boundingRect().center().x() < b->boundingRect().center().x();
        });
        std::vector<double> heights;
        for (QGraphicsItem* item : items)
            heights.push_back(static_cast<QGraphicsRectItem*>(item)->rect().height());
        return heights;
    }

    static long inversions(const std::vector<double>& values)
    {
        long count = 0;
        for (std::size_t i = 0; i < values.size(); ++i)
            for (std::size_t j = i + 1; j < values.size(); ++j)
                count += values[i] > values[j];
        return count;
    }

private slots:
    void columnCountChangesAndBubbleSort()
    {
        Widget widget;
        widget.show();

        auto* list = widget.findChild<QListWidget*>("algorithmSelection");
        auto* amount = widget.findChild<QSpinBox*>("amountChanger");
        auto* delay = widget.findChild<QSpinBox*>("delayChanger");
        auto* sortButton = widget.findChild<QPushButton*>("sortButton");
        auto* view = widget.findChild<QGraphicsView*>("cellsToSortBackground");
        auto* comparisonsLabel = widget.findChild<QLabel*>("LabelComparisons_var");
        auto* swapsLabel = widget.findChild<QLabel*>("LabelSwaps_var");
        QVERIFY(list && amount && delay && sortButton && view && comparisonsLabel && swapsLabel);
        QCOMPARE(view->scene()->items().size(), 100);

        emit list->itemClicked(list->item(0));  // Bubble Sort

        // Every count from 50 to 500 must give exactly that many columns, without leftover items
        for (int n : {150, 200, 250, 350, 400, 51, 300, 499, 500, 50})
        {
            amount->setValue(n);
            QCOMPARE(view->scene()->items().size(), n);
            const std::vector<double> heights = columnHeights(view->scene());
            std::vector<double> sorted = heights;
            std::sort(sorted.begin(), sorted.end());
            QVERIFY(std::adjacent_find(sorted.begin(), sorted.end()) == sorted.end());
        }

        delay->setValue(1);
        const int n = amount->value();
        const long expectedSwaps = inversions(columnHeights(view->scene()));

        sortButton->click();
        QTRY_COMPARE_WITH_TIMEOUT(sortButton->text(), QString("new sort"), 120000);

        const std::vector<double> heights = columnHeights(view->scene());
        QVERIFY(std::is_sorted(heights.begin(), heights.end()));
        QCOMPARE(comparisonsLabel->text().toLong(), static_cast<long>(n) * (n - 1));
        QCOMPARE(swapsLabel->text().toLong(), expectedSwaps);

        // "new sort" shuffles a fresh set of columns
        sortButton->click();
        QCOMPARE(view->scene()->items().size(), n);
        QCOMPARE(sortButton->text(), QString("sort"));
    }

    void cancelStopsTheSort()
    {
        Widget widget;
        widget.show();
        auto* list = widget.findChild<QListWidget*>("algorithmSelection");
        auto* sortButton = widget.findChild<QPushButton*>("sortButton");
        auto* view = widget.findChild<QGraphicsView*>("cellsToSortBackground");
        emit list->itemClicked(list->item(4));  // Quick Sort
        sortButton->click();
        QTest::qWait(100);
        QCOMPARE(sortButton->text(), QString("cancel"));
        sortButton->click();
        QCOMPARE(sortButton->text(), QString("new sort"));
        sortButton->click();
        QCOMPARE(view->scene()->items().size(), 100);
    }
};

QTEST_MAIN(WidgetTest)
#include "widget_test.moc"
