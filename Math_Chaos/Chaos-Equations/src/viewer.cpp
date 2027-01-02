#include "viewer.hpp"

#include "font_lookup.hpp"
#include "overlay_text.hpp"
#include "pixel_font.hpp"

#include <SFML/Config.hpp>
#include <SFML/OpenGL.hpp>

#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <ctime>
#include <fstream>
#include <iostream>

namespace chaos {

namespace {

constexpr int kFontSize = 16;
constexpr std::array<float, 3> kDotSizes = {1.0f, 3.0f, 10.0f};
constexpr sf::Uint8 kPointAlpha = 110;
constexpr sf::Uint8 kGlowAlpha = 22;  // glow adds up overlapping dots, so each one is much fainter
constexpr const char* kSaveFile = "saved.txt";
constexpr double kWheelFactor = 1.15;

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

double millisecondsSince(std::chrono::steady_clock::time_point start)
{
    return std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - start).count();
}

std::string timestampName()
{
    const std::time_t now = std::time(nullptr);
    std::tm local{};
#ifdef _WIN32
    localtime_s(&local, &now);
#else
    localtime_r(&now, &local);
#endif
    char text[48];
    std::strftime(text, sizeof text, "chaos_%Y%m%d_%H%M%S.png", &local);
    return text;
}

void addQuad(sf::VertexArray& vertices, float x, float y, float w, float h, sf::Color colour)
{
    vertices.append(sf::Vertex({x, y}, colour));
    vertices.append(sf::Vertex({x + w, y}, colour));
    vertices.append(sf::Vertex({x + w, y + h}, colour));
    vertices.append(sf::Vertex({x, y + h}, colour));
}

}  // namespace

Viewer::Viewer(const Options& options)
    : options_(options),
      rng_(options.seed.value_or(std::random_device{}())),
      outputScale_(static_cast<float>(options.scale)),
      smoothDots_(options.smoothDots)
{
    openWindow(options.fullscreen);
    vertices_.reserve(static_cast<std::size_t>(kIterations) * kSubStepsPerFrame);

    if (options.systemFont) {
        if (const auto path = findSystemFont())
            hasFont_ = font_.loadFromFile(*path);
    }
    if (!hasFont_)
        std::cerr << "No system font found: drawing text with the built-in pixel font"
                     " (install fonts-dejavu-core or set CHAOS_FONT for a nicer one).\n";

    if (options.start) {
        automatic_ = false;
        showMap(*options.start, options.startTime.value_or(TimeSweep::kStart));
    } else {
        showMap(randomMap(rng_), options.startTime.value_or(TimeSweep::kStart));
    }
}

void Viewer::openWindow(bool fullscreen)
{
    fullscreen_ = fullscreen;
    if (fullscreen)
        window_.create(sf::VideoMode::getDesktopMode(), "Chaos Equations", sf::Style::Fullscreen);
    else
        window_.create(sf::VideoMode(options_.width, options_.height), "Chaos Equations");
    window_.setFramerateLimit(60);
    window_.setKeyRepeatEnabled(false);
    const sf::Vector2u size = window_.getSize();
    window_.setView(sf::View(sf::FloatRect(0.f, 0.f, float(size.x), float(size.y))));
    resizeCanvas(size.x, size.y);
}

void Viewer::run()
{
    sf::Clock fpsClock;
    int frames = 0;
    while (window_.isOpen()) {
        sf::Event event;
        while (window_.pollEvent(event))
            onEvent(event);
        if (!window_.isOpen())
            break;

        if (!paused_) {
            const auto simulateStart = std::chrono::steady_clock::now();
            input_.direction = reverseHeld_ ? -1 : 1;
            input_.speed = (slowHeld_ ? 0.1 : 1.0) * (fastHeld_ ? 10.0 : 1.0);
            simulation_.step(input_, frame_, [this]() -> std::optional<QuadraticMap> {
                if (!automatic_)
                    return std::nullopt;
                const QuadraticMap next = randomMap(rng_);
                presentMap(next);
                return next;
            });
            const double simulated = millisecondsSince(simulateStart);

            const auto drawStart = std::chrono::steady_clock::now();
            fadeCanvas();
            drawPoints();
            canvas_.display();
            const double drawn = millisecondsSince(drawStart);
            simulateMs_ += (simulated - simulateMs_) * 0.1;
            drawMs_ += (drawn - drawMs_) * 0.1;
        } else {
            canvas_.display();
        }
        window_.clear();
        window_.draw(sf::Sprite(canvas_.getTexture()));
        drawOverlay();
        window_.display();

        ++frames;
        if (fpsClock.getElapsedTime() >= sf::seconds(0.5f)) {
            fps_ = frames / fpsClock.restart().asSeconds();
            frames = 0;
        }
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
        dragging_ = false;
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
    case sf::Event::MouseButtonPressed:
        if (event.mouseButton.button == sf::Mouse::Left) {
            dragging_ = true;
            lastMouse_ = {event.mouseButton.x, event.mouseButton.y};
        }
        break;
    case sf::Event::MouseButtonReleased:
        if (event.mouseButton.button == sf::Mouse::Left)
            dragging_ = false;
        break;
    case sf::Event::MouseMoved:
        if (dragging_) {
            input_.screen.drag(event.mouseMove.x - lastMouse_.x, event.mouseMove.y - lastMouse_.y);
            lastMouse_ = {event.mouseMove.x, event.mouseMove.y};
            viewChanged();
        }
        break;
    case sf::Event::MouseWheelScrolled:
        if (event.mouseWheelScroll.delta != 0.f) {
            const double factor = event.mouseWheelScroll.delta > 0 ? kWheelFactor : 1.0 / kWheelFactor;
            input_.screen.zoomAt(event.mouseWheelScroll.x, event.mouseWheelScroll.y, factor);
            viewChanged();
        }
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
        input_.hideTransient = !input_.hideTransient;
        simulation_.forgetPositions();
        say(input_.hideTransient ? "Hiding the first 100 iterates" : "Showing every iterate");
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
    case sf::Keyboard::O:
        smoothDots_ = !smoothDots_;
        say(smoothDots_ ? "Round, anti-aliased dots" : "Square dots");
        break;
    case sf::Keyboard::B:
        glow_ = !glow_;
        say(glow_ ? "Glow: overlapping dots add up" : "Glow off");
        break;
    case sf::Keyboard::F:
        openWindow(!fullscreen_);
        showMap(simulation_.map(), simulation_.sweep().t());
        break;
    case sf::Keyboard::X:
        saveScreenshot();
        break;
    case sf::Keyboard::S: {
        const std::string code = encode(simulation_.map());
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
    simulation_.setMap(map, startTime);
    presentMap(map);
}

void Viewer::presentMap(const QuadraticMap& map)
{
    std::uniform_real_distribution<double> hue(0.0, 1.0);
    const std::vector<Rgb> palette = iteratePalette(kIterations, hue(rng_));
    colours_.clear();
    for (const Rgb& c : palette)
        colours_.emplace_back(c.r, c.g, c.b, kPointAlpha);
    resetView();
    const std::string code = encode(map);
    window_.setTitle("Chaos Equations - " + code);
    std::cout << code << "    x' = " << formatComponent(map, 0) << "    y' = " << formatComponent(map, 1) << std::endl;
}

void Viewer::resetView()
{
    const sf::Vector2u size = canvas_.getSize();
    input_.screen = Screen::initial(size.x, size.y);
    viewChanged();
}

// The picture moves or zooms: what is on the canvas no longer matches, and positions measured
// before cannot be compared with the new ones.
void Viewer::viewChanged()
{
    canvas_.clear(sf::Color::Black);
    simulation_.forgetPositions();
}

// Fits the view to the middle 96% (in x and in y) of the iterates sampled in the last frame, so a few
// far-flung points do not shrink the picture.
void Viewer::centerOnPoints()
{
    const std::vector<Point>& sample = frame_.sample;
    if (sample.size() < 16) {
        resetView();
        return;
    }
    std::vector<double> xs, ys;
    xs.reserve(sample.size());
    ys.reserve(sample.size());
    for (const Point& p : sample) {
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
    input_.screen.centre = {(x0 + x1) / 2.0, (y0 + y1) / 2.0};
    input_.screen.scale = 0.85 / span;
    viewChanged();
}

void Viewer::resizeCanvas(unsigned width, unsigned height)
{
    canvas_.create(std::max(1u, width), std::max(1u, height));
    const Screen before = input_.screen;
    // keep the same world point in the middle and the same scale: more or less of the plane shows
    input_.screen.width = std::max(1u, width);
    input_.screen.height = std::max(1u, height);
    if (before.width <= 1 || before.height <= 1)
        input_.screen = Screen::initial(input_.screen.width, input_.screen.height);
    viewChanged();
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
    if (frame_.dots.empty())
        return;
    vertices_.clear();
    for (const Dot& dot : frame_.dots) {
        sf::Color colour = colours_[dot.iterate];
        if (glow_)
            colour.a = kGlowAlpha;
        vertices_.emplace_back(sf::Vector2f(dot.x, dot.y), colour);
    }
    // SFML draws points one pixel wide; the size and the rounding are plain OpenGL state of the
    // canvas's context.
    const float size = kDotSizes[static_cast<std::size_t>(dotSizeIndex_)] * outputScale_;
    if (canvas_.setActive(true)) {
        glPointSize(size);
        if (smoothDots_ && size > 1.f) {
            glEnable(GL_POINT_SMOOTH);
            glHint(GL_POINT_SMOOTH_HINT, GL_NICEST);
        } else {
            glDisable(GL_POINT_SMOOTH);
        }
    }
    canvas_.draw(vertices_.data(), vertices_.size(), sf::Points, glow_ ? sf::BlendAdd : sf::BlendAlpha);
}

void Viewer::say(const std::string& message)
{
    message_ = message;
    messageClock_.restart();
    std::cout << message << std::endl;
}

void Viewer::saveScreenshot()
{
    const std::string name = timestampName();
    say(canvas_.getTexture().copyToImage().saveToFile(name) ? "Saved " + name : "Could not write " + name);
}

std::vector<std::string> Viewer::statusLines() const
{
    StatusInfo info;
    info.code = encode(simulation_.map());
    info.t = simulation_.sweep().t();
    info.automatic = automatic_;
    info.paused = paused_;
    info.reverse = reverseHeld_;
    info.speed = slowHeld_ == fastHeld_ ? 0 : (slowHeld_ ? -1 : 1);
    info.xEquation = formatComponent(simulation_.map(), 0);
    info.yEquation = formatComponent(simulation_.map(), 1);
    info.fps = fps_;
    info.simulateMs = simulateMs_;
    info.drawMs = drawMs_;
    info.dots = frame_.dots.size();
    info.enteringCode = enteringCode_;
    info.entry = entry_;
    if (!message_.empty() && messageClock_.getElapsedTime() < sf::seconds(3.f))
        info.message = message_;
    info.showHelp = showHelp_;
    return chaos::statusLines(info);
}

void Viewer::drawLines(const std::vector<std::string>& lines, sf::Vector2f origin)
{
    if (hasFont_) {
        const unsigned size = static_cast<unsigned>(std::lround(kFontSize * outputScale_));
        const float lineHeight = font_.getLineSpacing(size);
        std::string text;
        for (const std::string& line : lines)
            text += line + "\n";
        sf::Text label(sf::String::fromUtf8(text.begin(), text.end()), font_, size);
        label.setFillColor(sf::Color(235, 235, 235));
        label.setPosition(origin.x + 14.f * outputScale_, origin.y + 10.f * outputScale_);
        const sf::FloatRect bounds = label.getGlobalBounds();
        sf::RectangleShape backdrop(sf::Vector2f(bounds.width + 16.f * outputScale_, std::max(bounds.height, lineHeight) + 14.f * outputScale_));
        backdrop.setPosition(bounds.left - 8.f * outputScale_, bounds.top - 7.f * outputScale_);
        backdrop.setFillColor(sf::Color(0, 0, 0, 150));
        window_.draw(backdrop);
        window_.draw(label);
        return;
    }
    // the built-in pixel font: every lit cell of every glyph is a small quad
    const float cell = std::max(1.f, std::round(2.f * outputScale_));
    const float advance = (kGlyphWidth + 1) * cell;
    const float lineHeight = (kGlyphHeight + 2) * cell;
    std::size_t longest = 0;
    std::vector<std::string> ascii;
    for (const std::string& line : lines) {
        ascii.push_back(asciiText(line));
        longest = std::max(longest, ascii.back().size());
    }
    const float margin = 8.f * outputScale_;
    sf::VertexArray quads(sf::Quads);
    addQuad(quads, origin.x, origin.y, static_cast<float>(longest) * advance + 2 * margin - cell,
            static_cast<float>(ascii.size()) * lineHeight + 2 * margin - 2 * cell, sf::Color(0, 0, 0, 170));
    float y = origin.y + margin;
    for (const std::string& line : ascii) {
        float x = origin.x + margin;
        for (const char symbol : line) {
            if (const Glyph* glyph = findGlyph(symbol)) {
                for (int row = 0; row < kGlyphHeight; ++row)
                    for (int column = 0; column < kGlyphWidth; ++column)
                        if (glyph->rows[static_cast<std::size_t>(row)][static_cast<std::size_t>(column)] == '#')
                            addQuad(quads, x + static_cast<float>(column) * cell, y + static_cast<float>(row) * cell, cell, cell,
                                    sf::Color(235, 235, 235));
            }
            x += advance;
        }
        y += lineHeight;
    }
    window_.draw(quads);
}

void Viewer::drawOverlay()
{
    std::vector<std::string> lines = statusLines();
    if (showHelp_) {
        for (const std::string& line : chaos::helpLines())
            lines.push_back(line);
    }
    drawLines(lines, {0.f, 0.f});
}

}  // namespace chaos
