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

namespace {

constexpr double kHeatFadeSeconds = 0.18;  // time constant of the highlight fading out
constexpr double kEaseSeconds = 0.045;     // time constant of a bar following its new height
constexpr float kHeatFloor = 0.02f;        // below this a highlight is gone

QColor mix(const QColor& from, const QColor& to, double t)
{
    t = std::clamp(t, 0.0, 1.0);
    return QColor::fromRgbF(from.redF() + (to.redF() - from.redF()) * t, from.greenF() + (to.greenF() - from.greenF()) * t,
                            from.blueF() + (to.blueF() - from.blueF()) * t);
}

// A cyan-to-magenta ramp for ColourMode::Height. It avoids the amber, red and green of the
// highlights and of the finished sweep, so the state of a bar stays readable on top of its height.
QColor heightColour(double v)
{
    return QColor::fromHsvF(0.5 + 0.38 * std::clamp(v, 0.0, 1.0), 0.55, 0.95);
}

}  // namespace

BarCanvas::BarCanvas(QWidget* parent) : QWidget(parent)
{
    setMinimumSize(240, 160);
    setSizePolicy(QSizePolicy::Expanding, QSizePolicy::Expanding);
    setAttribute(Qt::WA_OpaquePaintEvent);  // paintEvent covers every pixel
}

void BarCanvas::ensureSize()
{
    if (shown_.size() != values_.size()) {
        shown_ = values_;
        heat_.assign(values_.size(), 0.0f);
        heatKind_.assign(values_.size(), 0);
    }
}

void BarCanvas::setValues(std::vector<double> values)
{
    const bool sameLength = values.size() == values_.size();
    values_ = std::move(values);
    settled_ = std::min(settled_, static_cast<int>(values_.size()));
    ensureSize();
    if (!sameLength || !animated_)
        shown_ = values_;
    update();
}

void BarCanvas::setHighlight(int first, int second, bool swapped)
{
    for (const int index : {first, second}) {
        if (index >= 0 && index < static_cast<int>(heat_.size())) {
            heat_[static_cast<std::size_t>(index)] = 1.0f;
            heatKind_[static_cast<std::size_t>(index)] = swapped ? 2 : 1;
        }
    }
    update();
}

void BarCanvas::clearHighlight()
{
    std::fill(heat_.begin(), heat_.end(), 0.0f);
    update();
}

void BarCanvas::setSettled(int count)
{
    settled_ = std::clamp(count, 0, static_cast<int>(values_.size()));
    update();
}

void BarCanvas::setColourMode(ColourMode mode)
{
    mode_ = mode;
    update();
}

void BarCanvas::setAnimated(bool animated)
{
    animated_ = animated;
    if (!animated_)
        snap();
}

void BarCanvas::snap()
{
    shown_ = values_;
    std::fill(heat_.begin(), heat_.end(), 0.0f);
    update();
}

bool BarCanvas::tick(double dt)
{
    if (!animated_)
        return false;
    bool moving = false;
    const double ease = 1.0 - std::exp(-dt / kEaseSeconds);
    const float fade = static_cast<float>(std::exp(-dt / kHeatFadeSeconds));
    for (std::size_t i = 0; i < shown_.size(); ++i) {
        const double delta = values_[i] - shown_[i];
        if (std::fabs(delta) > 1e-4) {
            shown_[i] += delta * ease;
            moving = true;
        } else {
            shown_[i] = values_[i];
        }
        if (heat_[i] > 0.0f) {
            heat_[i] *= fade;
            if (heat_[i] < kHeatFloor)
                heat_[i] = 0.0f;
            else
                moving = true;
        }
    }
    if (moving)
        update();
    return moving;
}

QSize BarCanvas::sizeHint() const
{
    return {720, 480};
}

QColor BarCanvas::colourOfBar(int index) const
{
    if (index < settled_)
        return kSettled;
    const std::size_t i = static_cast<std::size_t>(index);
    const QColor base = mode_ == ColourMode::Height ? heightColour(values_[i]) : kBar;
    if (i < heat_.size() && heat_[i] > 0.0f)
        return mix(base, heatKind_[i] == 2 ? kSwapped : kCompared, heat_[i]);
    return base;
}

void BarCanvas::paintEvent(QPaintEvent*)
{
    QPainter painter(this);
    painter.fillRect(rect(), kBackground);
    const int n = static_cast<int>(values_.size());
    if (n == 0)
        return;

    // Work in device pixels so that every bar edge falls on a pixel boundary at any scale factor.
    const double dpr = devicePixelRatioF();
    const int deviceWidth = static_cast<int>(std::lround(width() * dpr));
    const int deviceHeight = static_cast<int>(std::lround(height() * dpr));
    const int topMargin = static_cast<int>(std::lround(8 * dpr));
    const double usable = std::max(1, deviceHeight - topMargin);
    const double columnWidth = static_cast<double>(deviceWidth) / n;
    // Leave a gutter between bars when there is room for it.
    const int gutter = columnWidth >= 4.0 * dpr ? std::max(1, static_cast<int>(std::lround(dpr))) : 0;

    painter.scale(1.0 / dpr, 1.0 / dpr);
    for (int i = 0; i < n; ++i) {
        const int left = static_cast<int>(std::lround(i * columnWidth));
        const int right = static_cast<int>(std::lround((i + 1) * columnWidth));
        const int barWidth = std::max(1, right - left - gutter);
        const int barHeight = std::max(1, static_cast<int>(std::lround(shown_[static_cast<std::size_t>(i)] * usable)));
        painter.fillRect(left, deviceHeight - barHeight, barWidth, barHeight, colourOfBar(i));
    }
}
