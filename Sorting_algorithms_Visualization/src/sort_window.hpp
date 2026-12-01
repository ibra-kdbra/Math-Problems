// The main window: algorithm list, column count, delay, the Sort / Cancel / Shuffle button, the
// step counters and the bar canvas.
//
//   Ready ──Sort──▶ Sorting ──(sort ends)──▶ Finished ──Shuffle──▶ Ready
//                      └────Cancel────▶ Cancelled ──Shuffle──▶ Ready
//
// Changing the column count, or picking another algorithm after a sort, also reshuffles.
#pragma once

#include "sort_algorithms.hpp"

#include <QTimer>
#include <QWidget>

#include <cstdint>
#include <memory>
#include <optional>
#include <random>

class BarCanvas;
class QLabel;
class QListWidget;
class QPushButton;
class QSpinBox;
class SortWorker;

class SortWindow : public QWidget {
    Q_OBJECT

public:
    enum class Phase { Ready, Sorting, Finished, Cancelled };

    static constexpr int kMinColumns = 10;
    static constexpr int kMaxColumns = 500;
    static constexpr int kMaxDelayMs = 50;

    // Without a seed the shuffles are seeded from std::random_device.
    explicit SortWindow(std::optional<std::uint32_t> seed = std::nullopt, QWidget* parent = nullptr);
    ~SortWindow() override;

    Phase phase() const { return phase_; }
    sortvis::Algorithm algorithm() const;
    BarCanvas* canvas() const { return canvas_; }

    void setAlgorithm(sortvis::Algorithm algorithm);
    void setColumnCount(int columns);
    void setDelay(int milliseconds);

    void startSort();   // only from Ready
    void cancelSort();  // only while Sorting; returns once the worker thread has ended
    void reshuffle();   // new random order, back to Ready

signals:
    // A sort ran to the end and the green sweep over the columns has finished.
    void sortSettled();

private:
    void onAction();
    void onFrame();
    void finishSort();
    void setPhase(Phase phase);
    void showCounters(std::uint64_t comparisons, std::uint64_t swaps);

    QListWidget* algorithms_;
    QSpinBox* columns_;
    QSpinBox* delay_;
    QPushButton* action_;
    QLabel* comparisons_;
    QLabel* swaps_;
    QLabel* status_;
    BarCanvas* canvas_;

    QTimer frameTimer_;
    std::unique_ptr<SortWorker> worker_;
    std::mt19937 rng_;
    Phase phase_ = Phase::Ready;
    int sweepStep_ = 1;
};
