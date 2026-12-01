#include "viewer.hpp"

#include "font_lookup.hpp"

#include <SFML/Config.hpp>
#include <SFML/OpenGL.hpp>

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdio>
#include <fstream>
#include <iostream>

namespace chaos {

namespace {

constexpr int kIterations = 800;         // iterates drawn for each value of t
constexpr int kTransient = 100;          // iterates hidden by the I key
constexpr int kSubStepsPerFrame = 500;   // values of t per frame
constexpr int kSampleEvery = 25;         // sub-steps between the samples kept for C
constexpr double kEscape = 1e6;          // an orbit beyond this is considered gone
constexpr std::array<float, 3> kDotSizes = {1.0f, 3.0f, 10.0f};
constexpr sf::Uint8 kPointAlpha = 110;
constexpr const char* kSaveFile = "saved.txt";

#if SFML_VERSION_MAJOR == 2 && SFML_VERSION_MINOR < 6
constexpr sf::Keyboard::Key kBackspace = sf::Keyboard::BackSpace;
#else
constexpr sf::Keyboard::Key kBackspace = sf::Keyboard::Backspace;
#endif

const char* trailName(int trail)
{
    static const char* const names[] = {"short", "long", "permanent", "none"};
    return names[trail];
}

std::string formatTime(double t)
{
    char text[32];
    std::snprintf(text, sizeof text, "%+.6f", t);
    return text;
}

}  // namespace

Viewer::Viewer(const ViewerOptions& options)
    : window_(sf::VideoMode(options.width, options.height), "Chaos Equations"),
      rng_(options.seed),
      previous_(kIterations),
      previousValid_(kIterations, 0)
{
    window_.setFramerateLimit(60);
    window_.setKeyRepeatEnabled(false);
    resizeCanvas(options.width, options.height);
    points_.reserve(static_cast<std::size_t>(kIterations) * kSubStepsPerFrame);

    if (const auto path = findSystemFont())
        hasFont_ = font_.loadFromFile(*path);
    if (!hasFont_)
        std::cerr << "No system font found (install fonts-dejavu-core or set CHAOS_FONT): running without text.\n";

    if (options.start) {
        automatic_ = false;
        showMap(*options.start, options.startTime.value_or(TimeSweep::kStart));
    } else {
        showMap(randomMap(rng_), options.startTime.value_or(TimeSweep::kStart));
    }
}

void Viewer::run()
{
    while (window_.isOpen()) {
        sf::Event event;
        while (window_.pollEvent(event))
            onEvent(event);
        if (!window_.isOpen())
            break;

        if (!paused_) {
            iterateFrame();
            fadeCanvas();
            drawPoints();
        }
        canvas_.display();
        window_.clear();
        window_.draw(sf::Sprite(canvas_.getTexture()));
        drawOverlay();
        window_.display();
    }
}

void Viewer::onEvent(const sf::Event& event)
{
    switch (event.type) {
    case sf::Event::Closed:
        window_.close();
        break;
    case sf::Event::Resized:
        window_.setView(sf::View(sf::FloatRect(0.f, 0.f, float(event.size.width), float(event.size.height))));
        resizeCanvas(event.size.width, event.size.height);
        break;
    case sf::Event::LostFocus:
        reverseHeld_ = slowHeld_ = fastHeld_ = false;
        break;
    case sf::Event::KeyPressed:
        if (enteringCode_)
            onCodeEntryKey(event.key.code);
        else
            onKey(event.key.code);
        break;
    case sf::Event::KeyReleased:
        if (event.key.code == sf::Keyboard::Space)
            reverseHeld_ = false;
        else if (event.key.code == sf::Keyboard::LShift)
            slowHeld_ = false;
        else if (event.key.code == sf::Keyboard::RShift)
            fastHeld_ = false;
        break;
    default:
        break;
    }
}

void Viewer::onKey(sf::Keyboard::Key key)
{
    switch (key) {
    case sf::Keyboard::Escape:
        window_.close();
        break;
    case sf::Keyboard::A:
        automatic_ = true;
        say("Automatic mode: a new equation after each sweep");
        break;
    case sf::Keyboard::R:
        automatic_ = false;
        say("Repeat mode: the same equation every sweep");
        break;
    case sf::Keyboard::N:
        showMap(randomMap(rng_));
        break;
    case sf::Keyboard::C:
        centerOnPoints();
        break;
    case sf::Keyboard::D:
        dotSizeIndex_ = (dotSizeIndex_ + 1) % static_cast<int>(kDotSizes.size());
        say("Dot size " + std::to_string(static_cast<int>(kDotSizes[static_cast<std::size_t>(dotSizeIndex_)])));
        break;
    case sf::Keyboard::I:
        hideTransient_ = !hideTransient_;
        forgetPositions();
        say(hideTransient_ ? "Hiding the first 100 iterates" : "Showing every iterate");
        break;
    case sf::Keyboard::T:
        trail_ = static_cast<Trail>((static_cast<int>(trail_) + 1) % 4);
        say(std::string("Trails: ") + trailName(static_cast<int>(trail_)));
        break;
    case sf::Keyboard::P:
        paused_ = !paused_;
        break;
    case sf::Keyboard::H:
        showHelp_ = !showHelp_;
        break;
    case sf::Keyboard::S: {
        const std::string code = encode(map_);
        std::ofstream file(kSaveFile, std::ios::app);
        file << code << '\n';
        say(file ? "Saved " + code + " to " + kSaveFile : std::string("Could not write ") + kSaveFile);
        break;
    }
    case sf::Keyboard::L:
        enteringCode_ = true;
        entry_.clear();
        break;
    case sf::Keyboard::Space:
        reverseHeld_ = true;
        break;
    case sf::Keyboard::LShift:
        slowHeld_ = true;
        break;
    case sf::Keyboard::RShift:
        fastHeld_ = true;
        break;
    default:
        break;
    }
}

// Typing a code after L: letters and '_' (the - key), Backspace, Enter to load, Esc to cancel.
void Viewer::onCodeEntryKey(sf::Keyboard::Key key)
{
    if (key >= sf::Keyboard::A && key <= sf::Keyboard::Z) {
        if (entry_.size() < kCodeLength)
            entry_ += static_cast<char>('A' + (key - sf::Keyboard::A));
    } else if (key == sf::Keyboard::Hyphen) {
        if (entry_.size() < kCodeLength)
            entry_ += '_';
    } else if (key == kBackspace) {
        if (!entry_.empty())
            entry_.pop_back();
    } else if (key == sf::Keyboard::Escape) {
        enteringCode_ = false;
    } else if (key == sf::Keyboard::Enter) {
        if (const auto map = decode(entry_)) {
            enteringCode_ = false;
            automatic_ = false;
            showMap(*map);
        } else {
            say("A code is six characters from _ and A to Z");
        }
    }
}

void Viewer::showMap(const QuadraticMap& map, double startTime)
{
    map_ = map;
    sweep_.restart(startTime);
    std::uniform_real_distribution<double> hue(0.0, 1.0);
    const std::vector<Rgb> palette = iteratePalette(kIterations, hue(rng_));
    colours_.clear();
    for (const Rgb& c : palette)
        colours_.emplace_back(c.r, c.g, c.b, kPointAlpha);
    resetView();
    const std::string code = encode(map_);
    window_.setTitle("Chaos Equations - " + code);
    std::cout << code << "    x' = " << formatComponent(map_, 0) << "    y' = " << formatComponent(map_, 1) << std::endl;
}

void Viewer::resetView()
{
    const sf::Vector2u size = canvas_.getSize();
    center_ = {0.0, 0.0};
    scale_ = std::min(size.x, size.y) / 5.0;  // about -2.5 to 2.5 vertically
    canvas_.clear(sf::Color::Black);
    forgetPositions();
}

// Fits the view to the middle 96% (in x and in y) of the iterates sampled in the last frame, so a few
// far-flung points do not shrink the picture.
void Viewer::centerOnPoints()
{
    if (sample_.size() < 16) {
        resetView();
        return;
    }
    std::vector<double> xs, ys;
    xs.reserve(sample_.size());
    ys.reserve(sample_.size());
    for (const Point& p : sample_) {
        xs.push_back(p.x);
        ys.push_back(p.y);
    }
    const auto quantile = [](std::vector<double>& v, double q) {
        auto nth = v.begin() + static_cast<std::ptrdiff_t>(q * static_cast<double>(v.size() - 1));
        std::nth_element(v.begin(), nth, v.end());
        return *nth;
    };
    const double x0 = quantile(xs, 0.02), x1 = quantile(xs, 0.98);
    const double y0 = quantile(ys, 0.02), y1 = quantile(ys, 0.98);
    const sf::Vector2u size = canvas_.getSize();
    const double span = std::max({(x1 - x0) / size.x, (y1 - y0) / size.y, 1e-9});
    center_ = {(x0 + x1) / 2.0, (y0 + y1) / 2.0};
    scale_ = 0.85 / span;
    canvas_.clear(sf::Color::Black);
    forgetPositions();
}

void Viewer::resizeCanvas(unsigned width, unsigned height)
{
    canvas_.create(std::max(1u, width), std::max(1u, height));
    canvas_.clear(sf::Color::Black);
    forgetPositions();
}

void Viewer::forgetPositions()
{
    std::fill(previousValid_.begin(), previousValid_.end(), 0);
}

sf::Vector2f Viewer::toScreen(Point p) const
{
    const sf::Vector2u size = canvas_.getSize();
    return {static_cast<float>(size.x / 2.0 + (p.x - center_.x) * scale_),
            static_cast<float>(size.y / 2.0 - (p.y - center_.y) * scale_)};
}

// For each of kSubStepsPerFrame values of t: start at (t, t), apply the map kIterations times and
// keep the iterates that land on screen; then let the sweep choose the next t from how far the
// fastest visible iterate moved.
void Viewer::iterateFrame()
{
    const int direction = reverseHeld_ ? -1 : 1;
    const double speed = (slowHeld_ ? 0.1 : 1.0) * (fastHeld_ ? 10.0 : 1.0);
    const sf::Vector2u size = canvas_.getSize();
    const float width = static_cast<float>(size.x);
    const float height = static_cast<float>(size.y);
    const int first = hideTransient_ ? kTransient : 0;

    points_.clear();
    sample_.clear();
    for (int step = 0; step < kSubStepsPerFrame; ++step) {
        const double t = sweep_.t();
        const PlaneMap f = map_.at(t);
        const bool sampling = step % kSampleEvery == 0;
        Point p{t, t};
        bool anyVisible = false;
        bool measured = false;
        float fastest = 0.f;
        for (int i = 0; i < kIterations; ++i) {
            p = f(p);
            if (!(std::fabs(p.x) < kEscape && std::fabs(p.y) < kEscape)) {  // escaped (or NaN)
                std::fill(previousValid_.begin() + i, previousValid_.end(), 0);
                break;
            }
            if (sampling)
                sample_.push_back(p);
            if (i < first)
                continue;
            const sf::Vector2f q = toScreen(p);
            const auto index = static_cast<std::size_t>(i);
            if (q.x < 0.f || q.y < 0.f || q.x >= width || q.y >= height) {
                previousValid_[index] = 0;
                continue;
            }
            anyVisible = true;
            points_.emplace_back(q, colours_[index]);
            if (previousValid_[index]) {
                const sf::Vector2f d = q - previous_[index];
                fastest = std::max(fastest, d.x * d.x + d.y * d.y);
                measured = true;
            }
            previous_[index] = q;
            previousValid_[index] = 1;
        }

        const Observation seen = !anyVisible ? Observation::nothingVisible()
                                 : measured  ? Observation::moved(std::sqrt(static_cast<double>(fastest)))
                                             : Observation::notMeasured();
        const bool sweepDone = sweep_.advance(seen, direction, speed);
        if (seen.kind == Observation::Kind::NothingVisible)
            forgetPositions();  // the skip is too large to compare positions across it
        if (sweepDone) {
            if (automatic_)
                showMap(randomMap(rng_));
            else
                forgetPositions();
        }
    }
}

// Exponential fade (multiply) followed by a subtraction of one level, so that faint pixels really
// reach black instead of lingering at a low value because of 8-bit rounding.
void Viewer::fadeCanvas()
{
    if (trail_ == Trail::Permanent)
        return;
    if (trail_ == Trail::None) {
        canvas_.clear(sf::Color::Black);
        return;
    }
    const sf::Vector2u size = canvas_.getSize();
    sf::RectangleShape cover(sf::Vector2f(float(size.x), float(size.y)));
    const sf::Uint8 keep = trail_ == Trail::Short ? 205 : 245;  // 80% or 96% per frame
    cover.setFillColor(sf::Color(keep, keep, keep, 255));
    canvas_.draw(cover, sf::BlendMode(sf::BlendMode::Zero, sf::BlendMode::SrcColor));
    cover.setFillColor(sf::Color(1, 1, 1, 0));
    canvas_.draw(cover, sf::BlendMode(sf::BlendMode::One, sf::BlendMode::One, sf::BlendMode::ReverseSubtract));
}

void Viewer::drawPoints()
{
    if (points_.empty())
        return;
    // SFML draws points one pixel wide; the size is plain OpenGL state of the canvas's context.
    if (canvas_.setActive(true))
        glPointSize(kDotSizes[static_cast<std::size_t>(dotSizeIndex_)]);
    canvas_.draw(points_.data(), points_.size(), sf::Points, sf::BlendAlpha);
}

void Viewer::say(const std::string& message)
{
    message_ = message;
    messageClock_.restart();
    std::cout << message << std::endl;
}

void Viewer::drawOverlay()
{
    if (!hasFont_)
        return;
    std::string text = encode(map_) + "    t = " + formatTime(sweep_.t()) + "    " + (automatic_ ? "automatic" : "repeat");
    if (paused_)
        text += "    paused";
    if (reverseHeld_)
        text += "    reverse";
    if (slowHeld_ != fastHeld_)
        text += slowHeld_ ? "    x0.1" : "    x10";
    text += "\nx' = " + formatComponent(map_, 0) + "\ny' = " + formatComponent(map_, 1);
    if (enteringCode_)
        text += "\nLoad code: " + entry_ + std::string(kCodeLength - entry_.size(), '.') + "   (Enter loads, Esc cancels)";
    if (!message_.empty() && messageClock_.getElapsedTime() < sf::seconds(3.f))
        text += "\n" + message_;
    if (showHelp_) {
        text += "\n\nA automatic   R repeat   N new equation   C center   D dot size   I hide first 100 iterates"
                "\nT trails   P pause   S save code   L load code   H help   Esc quit"
                "\nhold Space: reverse   hold LShift: slower   hold RShift: faster";
    } else {
        text += "\nH: help";
    }

    sf::Text label(sf::String::fromUtf8(text.begin(), text.end()), font_, 16);
    label.setFillColor(sf::Color(235, 235, 235));
    label.setPosition(14.f, 10.f);
    const sf::FloatRect bounds = label.getGlobalBounds();
    sf::RectangleShape backdrop(sf::Vector2f(bounds.width + 16.f, bounds.height + 14.f));
    backdrop.setPosition(bounds.left - 8.f, bounds.top - 7.f);
    backdrop.setFillColor(sf::Color(0, 0, 0, 150));
    window_.draw(backdrop);
    window_.draw(label);
}

}  // namespace chaos
