// The main window: algorithm list, initial order, column count, speed, the Sort / Cancel / Shuffle
// button, Pause and Step, the step counters and the bar canvas.
//
//   Ready ──Sort──▶ Sorting ──(sort ends)──▶ Finished ──Shuffle──▶ Ready
//                      └────Cancel────▶ Cancelled ──Shuffle──▶ Ready
//
// While Sorting the sort can be paused and advanced one step at a time. Changing the column count
// or the initial order, or picking another algorithm after a sort, also reshuffles.
#pragma once

#include "sort_algorithms.hpp"

#include <QElapsedTimer>
#include <QTimer>
#include <QWidget>

#include <cstdint>
#include <memory>
#include <optional>
#include <random>

class BarCanvas;
class QCheckBox;
class QComboBox;
class QLabel;
class QListWidget;
class QPushButton;
class QSlider;
class QSpinBox;
class SortWorker;

class SortWindow : public QWidget {
    Q_OBJECT

public:
    enum class Phase { Ready, Sorting, Finished, Cancelled };

    static constexpr int kMinColumns = 10;
    static constexpr int kMaxColumns = 500;
    static constexpr int kMaxDelayMs = 50;

    // The speed slider runs from 0 (slowest) to 100 (no pause at all); the delay after each
    // comparison falls with the square of the distance from the fast end, which gives fine control
    // where the sort is fast. Both functions are monotonic and every delay in 0..kMaxDelayMs is
    // reachable: delayForSpeed(speedForDelay(d)) == d.
    static int delayForSpeed(int speed);
    static int speedForDelay(int delayMs);

    // Without a seed the shuffles are seeded from std::random_device.
    explicit SortWindow(std::optional<std::uint32_t> seed = std::nullopt, QWidget* parent = nullptr);
    ~SortWindow() override;

    Phase phase() const { return phase_; }
    sortvis::Algorithm algorithm() const;
    sortvis::Order order() const;
    BarCanvas* canvas() const { return canvas_; }
    bool paused() const;

    void setAlgorithm(sortvis::Algorithm algorithm);
    void setOrder(sortvis::Order order);
    void setColumnCount(int columns);
    void setDelay(int milliseconds);
    void setColourByHeight(bool enabled);

    void startSort();   // only from Ready
    void cancelSort();  // only while Sorting; returns once the worker thread has ended
    void reshuffle();   // new order, back to Ready
    // Pauses or resumes. Before the sort has started, the sort will start paused.
    void setPaused(bool paused);
    // One step (a comparison or an exchange) of a paused sort; from Ready it starts the sort paused.
    void step();

signals:
    // A sort ran to the end and the green sweep over the columns has finished.
    void sortSettled();

private:
    void onAction();
    void onFrame();
    void finishSort();
    void setPhase(Phase phase);
    void showCounters(std::uint64_t comparisons, std::uint64_t swaps);
    void showAlgorithmSummary();
    void showStatus();
    void startFrames();

    QListWidget* algorithms_;
    QLabel* summary_;
    QComboBox* order_;
    QSpinBox* columns_;
    QSpinBox* delay_;
    QSlider* speed_;
    QPushButton* action_;
    QPushButton* pause_;
    QPushButton* step_;
    QCheckBox* colours_;
    QCheckBox* animate_;
    QLabel* comparisons_;
    QLabel* swaps_;
    QLabel* accesses_;
    QLabel* status_;
    BarCanvas* canvas_;

    QTimer frameTimer_;
    QElapsedTimer frameClock_;
    std::unique_ptr<SortWorker> worker_;
    std::mt19937 rng_;
    Phase phase_ = Phase::Ready;
    bool sweeping_ = false;
    int sweepStep_ = 1;
};
