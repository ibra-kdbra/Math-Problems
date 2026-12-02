// Paints the columns being sorted: one bar per value, heights given as fractions of the canvas
// height. The latest compared or exchanged pair glows amber (compared) or red (exchanged) and
// fades back to the bar colour; bar heights ease towards their new values, so an exchange slides
// instead of jumping; and once a sort has finished the bars turn green from left to right
// (setSettled). Bars are snapped to device pixels, so they are crisp on high-DPI screens too.
#pragma once

#include <QColor>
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

    // How the bars that are not highlighted are coloured.
    enum class ColourMode { Single, Height };

    explicit BarCanvas(QWidget* parent = nullptr);

    void setValues(std::vector<double> values);  // each in (0, 1]
    const std::vector<double>& values() const { return values_; }
    // The heights as currently drawn: they follow values() with a short delay when animation is on.
    const std::vector<double>& shownValues() const { return shown_; }

    void setHighlight(int first, int second, bool swapped);
    void clearHighlight();

    void setSettled(int count);  // the leftmost `count` bars are drawn as sorted
    int settled() const { return settled_; }

    void setColourMode(ColourMode mode);
    ColourMode colourMode() const { return mode_; }

    // Smooth animation (on by default): heights ease and highlights fade as tick() is called.
    void setAnimated(bool animated);
    bool animated() const { return animated_; }
    // Advances the animation by dt seconds (the window calls this once per frame). Returns true
    // while something is still moving.
    bool tick(double dt);
    // Jumps to the final state of the animation.
    void snap();

    QColor colourOfBar(int index) const;  // the colour bar `index` is drawn with now

    QSize sizeHint() const override;

protected:
    void paintEvent(QPaintEvent* event) override;

private:
    void ensureSize();

    std::vector<double> values_;
    std::vector<double> shown_;
    std::vector<float> heat_;           // 1 right after a step, fading to 0
    std::vector<unsigned char> heatKind_;  // 1 compared, 2 exchanged
    int settled_ = 0;
    ColourMode mode_ = ColourMode::Single;
    bool animated_ = true;
};
