// The SFML window: runs the simulation every frame, draws the iterates into a persistent canvas
// that fades according to the trail setting, and shows the overlay and the help panel.
#pragma once

#include "options.hpp"
#include "palette.hpp"
#include "quadratic_map.hpp"
#include "simulation.hpp"
#include "time_sweep.hpp"

#include <SFML/Graphics.hpp>

#include <cstdint>
#include <optional>
#include <random>
#include <string>
#include <vector>

namespace chaos {

class Viewer {
public:
    explicit Viewer(const Options& options);
    void run();  // returns when the window is closed

private:
    enum class Trail { Short, Long, Permanent, None };

    void onEvent(const sf::Event& event);
    void onKey(sf::Keyboard::Key key);
    void onCodeEntryKey(sf::Keyboard::Key key);
    void showMap(const QuadraticMap& map, double startTime = TimeSweep::kStart);
    void presentMap(const QuadraticMap& map);  // colours, view, title and console line of a new map
    void resetView();
    void centerOnPoints();
    void viewChanged();
    void resizeCanvas(unsigned width, unsigned height);
    void openWindow(bool fullscreen);
    void fadeCanvas();
    void drawPoints();
    void drawOverlay();
    void drawLines(const std::vector<std::string>& lines, sf::Vector2f origin);
    void say(const std::string& message);
    void saveScreenshot();
    std::vector<std::string> statusLines() const;

    Options options_;
    sf::RenderWindow window_;
    sf::RenderTexture canvas_;
    sf::Font font_;
    bool hasFont_ = false;

    std::mt19937 rng_;
    Simulation simulation_;
    FrameInput input_;
    FrameOutput frame_;
    std::vector<sf::Color> colours_;   // one per iterate index
    std::vector<sf::Vertex> vertices_; // this frame's visible iterates
    float outputScale_ = 1.f;          // options_.scale

    bool automatic_ = true;
    bool paused_ = false;
    bool reverseHeld_ = false;
    bool slowHeld_ = false;
    bool fastHeld_ = false;
    bool showHelp_ = false;
    bool smoothDots_ = true;
    bool glow_ = false;
    bool fullscreen_ = false;
    int dotSizeIndex_ = 0;
    Trail trail_ = Trail::Long;

    bool dragging_ = false;
    sf::Vector2i lastMouse_;

    bool enteringCode_ = false;
    std::string entry_;
    std::string message_;
    sf::Clock messageClock_;

    // timing shown in the overlay (smoothed)
    double fps_ = 0;
    double simulateMs_ = 0;
    double drawMs_ = 0;
};

}  // namespace chaos
