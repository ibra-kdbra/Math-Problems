#include "bar_canvas.hpp"

#include <QPainter>

#include <algorithm>
#include <cmath>
#include <utility>

const QColor BarCanvas::kBackground(0x1b, 0x1f, 0x27);
const QColor BarCanvas::kBar(0x9a, 0xad, 0xc8);
const QColor BarCanvas::kCompared(0xf0, 0xb4, 0x29);
const QColor BarCanvas::kSwapped(0xe8, 0x59, 0x4a);
const QColor BarCanvas::kSettled(0x4c, 0xc3, 0x6b);

BarCanvas::BarCanvas(QWidget* parent) : QWidget(parent)
{
    setMinimumSize(240, 160);
    setSizePolicy(QSizePolicy::Expanding, QSizePolicy::Expanding);
    setAttribute(Qt::WA_OpaquePaintEvent);  // paintEvent covers every pixel
}

void BarCanvas::setValues(std::vector<double> values)
{
    values_ = std::move(values);
    settled_ = std::min(settled_, static_cast<int>(values_.size()));
    update();
}

void BarCanvas::setHighlight(int first, int second, bool swapped)
{
    first_ = first;
    second_ = second;
    swapped_ = swapped;
    update();
}

void BarCanvas::clearHighlight()
{
    setHighlight(-1, -1, false);
}

void BarCanvas::setSettled(int count)
{
    settled_ = std::clamp(count, 0, static_cast<int>(values_.size()));
    update();
}

QSize BarCanvas::sizeHint() const
{
    return {720, 480};
}

QColor BarCanvas::colorOf(int index) const
{
    if (index < settled_)
        return kSettled;
    if (index == first_ || index == second_)
        return swapped_ ? kSwapped : kCompared;
    return kBar;
}

void BarCanvas::paintEvent(QPaintEvent*)
{
    QPainter painter(this);
    painter.fillRect(rect(), kBackground);
    const int n = static_cast<int>(values_.size());
    if (n == 0)
        return;

    const int topMargin = 8;
    const double usable = std::max(1, height() - topMargin);
    const double columnWidth = static_cast<double>(width()) / n;
    // Leave a one-pixel gutter between bars when there is room for it.
    const int gutter = columnWidth >= 4.0 ? 1 : 0;

    for (int i = 0; i < n; ++i) {
        const int left = static_cast<int>(std::lround(i * columnWidth));
        const int right = static_cast<int>(std::lround((i + 1) * columnWidth));
        const int barWidth = std::max(1, right - left - gutter);
        const int barHeight = std::max(1, static_cast<int>(std::lround(values_[i] * usable)));
        painter.fillRect(left, height() - barHeight, barWidth, barHeight, colorOf(i));
    }
}
