// The SFML window: iterates the current map for a range of t every frame and draws the iterates
// into a persistent canvas that fades according to the trail setting.
#pragma once

#include "palette.hpp"
#include "quadratic_map.hpp"
#include "time_sweep.hpp"

#include <SFML/Graphics.hpp>

#include <cstdint>
#include <optional>
#include <random>
#include <string>
#include <vector>

namespace chaos {

struct ViewerOptions {
    std::optional<QuadraticMap> start;  // shown in repeat mode; random maps in automatic mode otherwise
    std::optional<double> startTime;    // initial t (default: the start of the sweep)
    std::uint32_t seed = 0;             // for the random maps and colours
    unsigned width = 1280;
    unsigned height = 720;
};

class Viewer {
public:
    explicit Viewer(const ViewerOptions& options);
    void run();  // returns when the window is closed

private:
    enum class Trail { Short, Long, Permanent, None };

    void onEvent(const sf::Event& event);
    void onKey(sf::Keyboard::Key key);
    void onCodeEntryKey(sf::Keyboard::Key key);
    void showMap(const QuadraticMap& map, double startTime = TimeSweep::kStart);
    void resetView();
    void centerOnPoints();
    void resizeCanvas(unsigned width, unsigned height);
    void forgetPositions();
    void iterateFrame();
    void fadeCanvas();
    void drawPoints();
    void drawOverlay();
    void say(const std::string& message);
    sf::Vector2f toScreen(Point p) const;

    sf::RenderWindow window_;
    sf::RenderTexture canvas_;
    sf::Font font_;
    bool hasFont_ = false;

    std::mt19937 rng_;
    QuadraticMap map_;
    TimeSweep sweep_;
    std::vector<sf::Color> colours_;  // one per iterate index

    // previous screen position of every iterate, for measuring how fast the picture moves
    std::vector<sf::Vector2f> previous_;
    std::vector<char> previousValid_;
    std::vector<sf::Vertex> points_;  // this frame's visible iterates
    std::vector<Point> sample_;       // a sample of this frame's iterates (visible or not), for C

    Point center_{0.0, 0.0};  // world point at the middle of the window
    double scale_ = 1.0;      // pixels per unit

    bool automatic_ = true;
    bool paused_ = false;
    bool hideTransient_ = false;
    bool reverseHeld_ = false;
    bool slowHeld_ = false;
    bool fastHeld_ = false;
    bool showHelp_ = false;
    int dotSizeIndex_ = 0;
    Trail trail_ = Trail::Long;

    bool enteringCode_ = false;
    std::string entry_;
    std::string message_;
    sf::Clock messageClock_;
};

}  // namespace chaos
