// Paints the columns being sorted: one bar per value, heights given as fractions of the canvas
// height. The latest compared or exchanged pair is highlighted, and once a sort has finished the
// bars turn green from left to right (setSettled).
#pragma once

#include <QWidget>

#include <vector>

class BarCanvas : public QWidget {
    Q_OBJECT

public:
    static const QColor kBackground;
    static const QColor kBar;
    static const QColor kCompared;
    static const QColor kSwapped;
    static const QColor kSettled;

    explicit BarCanvas(QWidget* parent = nullptr);

    void setValues(std::vector<double> values);  // each in (0, 1]
    const std::vector<double>& values() const { return values_; }

    void setHighlight(int first, int second, bool swapped);
    void clearHighlight();

    void setSettled(int count);  // the leftmost `count` bars are drawn as sorted
    int settled() const { return settled_; }

    QSize sizeHint() const override;

protected:
    void paintEvent(QPaintEvent* event) override;

private:
    QColor colorOf(int index) const;

    std::vector<double> values_;
    int first_ = -1;
    int second_ = -1;
    bool swapped_ = false;
    int settled_ = 0;
};
