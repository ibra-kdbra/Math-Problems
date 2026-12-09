// Mandelbrot Coloring: an SFML 3 window that draws the Mandelbrot set on every hardware thread,
// tile by tile and progressively, with several colour schemes and supersampling.

#include "controls.hpp"
#include "font_lookup.hpp"
#include "fractal.hpp"
#include "options.hpp"
#include "overlay.hpp"
#include "pixel_font.hpp"
#include "renderer.hpp"

#include <SFML/Graphics.hpp>
#include <algorithm>
#include <array>
#include <chrono>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <ctime>
#include <iostream>
#include <optional>
#include <string>
#include <thread>
#include <vector>

namespace {

constexpr float margin = 8.F;

// Draws overlay text with a system monospace font if one was found, else with the pixel font.
class TextOverlay {
public:
    explicit TextOverlay(const bool allow_system_font)
    {
        if (!allow_system_font)
            return;
        if (const auto path = mandel::find_monospace_font()) {
            sf::Font loaded;
            if (loaded.openFromFile(*path)) {
                font_ = std::move(loaded);
                path_ = *path;
            }
        }
    }

    [[nodiscard]] const std::string& font_path() const { return path_; }

    void draw(sf::RenderTarget& target, const std::vector<std::string>& lines, const sf::Vector2f origin) const
    {
        if (font_)
            draw_with_font(target, lines, origin);
        else
            draw_with_pixels(target, lines, origin);
    }

private:
    static constexpr unsigned font_size = 14;
    static constexpr float cell = 2.F;            // screen pixels per pixel-font cell
    static constexpr float pixel_line = 9 * cell; // 7 cells of glyph and 2 of spacing

    static void add_rectangle(sf::VertexArray& vertices, const float x, const float y, const float w, const float h,
                              const sf::Color colour)
    {
        const sf::Vector2f a{ x, y };
        const sf::Vector2f b{ x + w, y };
        const sf::Vector2f c{ x + w, y + h };
        const sf::Vector2f d{ x, y + h };
        for (const auto corner : { a, b, c, a, c, d })
            vertices.append(sf::Vertex{ corner, colour });
    }

    void draw_with_font(sf::RenderTarget& target, const std::vector<std::string>& lines,
                        const sf::Vector2f origin) const
    {
        std::vector<sf::Text> texts;
        float width = 0;
        float y = origin.y + margin;
        for (const auto& line : lines) {
            sf::Text text(*font_, line, font_size);
            text.setPosition({ origin.x + margin, y });
            text.setFillColor(sf::Color::White);
            width = std::max(width, text.getLocalBounds().size.x);
            y += text.getFont().getLineSpacing(font_size);
            texts.push_back(std::move(text));
        }
        sf::RectangleShape box({ width + 2 * margin, y - origin.y + margin / 2 });
        box.setPosition(origin);
        box.setFillColor(sf::Color(0, 0, 0, 175));
        target.draw(box);
        for (const auto& text : texts)
            target.draw(text);
    }

    static void draw_with_pixels(sf::RenderTarget& target, const std::vector<std::string>& lines,
                                 const sf::Vector2f origin)
    {
        sf::VertexArray vertices(sf::PrimitiveType::Triangles);
        std::size_t longest = 0;
        for (const auto& line : lines)
            longest = std::max(longest, line.size());
        const float box_width = static_cast<float>(longest) * (mandel::glyph_width + 1) * cell + 2 * margin - cell;
        const float box_height = static_cast<float>(lines.size()) * pixel_line + 2 * margin - 2 * cell;
        add_rectangle(vertices, origin.x, origin.y, box_width, box_height, sf::Color(0, 0, 0, 175));
        float y = origin.y + margin;
        for (const auto& line : lines) {
            float x = origin.x + margin;
            for (const char symbol : line) {
                if (const auto* glyph = mandel::find_glyph(symbol)) {
                    for (int row = 0; row < mandel::glyph_height; ++row)
                        for (int column = 0; column < mandel::glyph_width; ++column)
                            if (glyph->rows[static_cast<std::size_t>(row)][static_cast<std::size_t>(column)] == '#')
                                add_rectangle(vertices, x + static_cast<float>(column) * cell,
                                              y + static_cast<float>(row) * cell, cell, cell, sf::Color::White);
                }
                x += (mandel::glyph_width + 1) * cell;
            }
            y += pixel_line;
        }
        target.draw(vertices);
    }

    std::optional<sf::Font> font_;
    std::string path_;
};

std::string timestamp_name()
{
    const std::time_t now = std::time(nullptr);
    std::tm local{};
#ifdef _WIN32
    localtime_s(&local, &now);
#else
    localtime_r(&now, &local);
#endif
    std::array<char, 48> text{};
    std::strftime(text.data(), text.size(), "mandelbrot_%Y%m%d_%H%M%S.png", &local);
    return text.data();
}

bool save_png(const std::vector<std::uint8_t>& rgba, const unsigned width, const unsigned height,
              const std::string& path)
{
    const sf::Image image({ width, height }, rgba.data());
    return image.saveToFile(path);
}

double milliseconds_since(const std::chrono::steady_clock::time_point start)
{
    return std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - start).count();
}

int run_render(const mandel::Options& options, const unsigned threads)
{
    const auto settings = options.explorer.settings(options.width, options.height);
    const auto start = std::chrono::steady_clock::now();
    const auto image = mandel::render_image(settings, { 1, settings.samples }, threads);
    const double ms = milliseconds_since(start);
    if (!save_png(image, settings.width, settings.height, options.render_path)) {
        std::cerr << "mandelbrot: cannot write " << options.render_path << '\n';
        return 1;
    }
    std::printf("%s: %ux%u, %dx%d samples, %u threads, %.0f ms\n", options.render_path.c_str(), settings.width,
                settings.height, settings.samples, settings.samples, threads, ms);
    return 0;
}

int run_bench(const mandel::Options& options, const unsigned threads)
{
    struct Case {
        const char* name;
        mandel::View view;
        int limit;
    };
    const Case cases[] = {
        { "whole set", {}, 250 },
        { "seahorse valley (span 0.002)", { mandel::Complex(-0.7436L, 0.1318L), 0.002L }, 1000 },
        { "inside the main cardioid (span 0.2)", { mandel::Complex(-0.1L, 0.0L), 0.2L }, 1000 },
    };
    std::printf("%ux%u pixels, smooth colours, best of 3 runs\n", options.width, options.height);
    for (const auto& c : cases) {
        mandel::RenderSettings settings = options.explorer.settings(options.width, options.height);
        settings.view = c.view;
        settings.limit = c.limit;
        for (const unsigned t : { 1U, threads }) {
            double best = 1e300;
            for (int run = 0; run < 3; ++run) {
                const auto start = std::chrono::steady_clock::now();
                mandel::render_image(settings, { 1, 1 }, t);
                best = std::min(best, milliseconds_since(start));
            }
            std::printf("  %-40s limit %-5d %2u thread%s %8.1f ms\n", c.name, c.limit, t, t == 1 ? " " : "s", best);
            if (threads == 1)
                break;
        }
    }
    return 0;
}

} // namespace

int main(int argc, char** argv)
{
    const mandel::Options options = mandel::parse_options(std::vector<std::string>(argv + 1, argv + argc));
    if (!options.error.empty()) {
        std::cerr << "mandelbrot: " << options.error << '\n';
        return 2;
    }
    if (options.help) {
        std::cout << mandel::usage();
        return 0;
    }
    const unsigned threads =
        options.threads != 0 ? options.threads : mandel::worker_count(std::thread::hardware_concurrency());
    if (options.bench)
        return run_bench(options, threads);
    if (!options.render_path.empty())
        return run_render(options, threads);

    constexpr auto title = "Mandelbrot Coloring";
    unsigned width = options.width;
    unsigned height = options.height;
    bool fullscreen = options.fullscreen;
    sf::RenderWindow window;
    const auto open_window = [&] {
        if (fullscreen)
            window.create(sf::VideoMode::getDesktopMode(), title, sf::Style::Default, sf::State::Fullscreen);
        else
            window.create(sf::VideoMode({ width, height }), title, sf::Style::Default, sf::State::Windowed);
        window.setFramerateLimit(60);
        const auto size = window.getSize();
        width = std::max(1U, size.x);
        height = std::max(1U, size.y);
        window.setView(
            sf::View(sf::FloatRect({ 0.F, 0.F }, { static_cast<float>(width), static_cast<float>(height) })));
    };
    open_window();

    const TextOverlay text(!options.no_system_font);
    sf::Texture texture(sf::Vector2u{ width, height });
    std::vector<std::uint8_t> frame(static_cast<std::size_t>(width) * height * 4, 0);
    for (std::size_t i = 3; i < frame.size(); i += 4)
        frame[i] = 255;
    texture.update(frame.data());

    mandel::Renderer renderer(threads);
    mandel::Explorer explorer = options.explorer;
    std::vector<int> tile_pass; // best pass applied to each tile of the current picture
    double progress = 0;
    double render_ms = 0;
    std::size_t tiles_total = 1;
    std::size_t tiles_done = 0;
    const auto start_picture = [&] {
        const auto settings = explorer.settings(width, height);
        tile_pass.assign(mandel::tiles_of(width, height).size(), -1);
        tiles_total = tile_pass.size() * mandel::passes_for(settings).size();
        tiles_done = 0;
        progress = 0;
        renderer.start(settings);
    };
    // Show the old picture moved to the new view at once, then draw the real one.
    const auto change_view = [&](const mandel::View& before) {
        mandel::resample_frame(frame, width, height, before, explorer.view);
        texture.update(frame.data());
        start_picture();
    };
    start_picture();

    bool show_overlay = true;
    bool show_help = false;
    std::string message;
    sf::Clock message_clock;
    sf::Clock fps_clock;
    int frames = 0;
    double fps = 0;
    double frame_ms = 0;
    bool dragging = false;
    bool moved = false;
    sf::Vector2i press{};
    sf::Vector2i last{};

    while (window.isOpen()) {
        const auto frame_start = std::chrono::steady_clock::now();
        while (const std::optional event = window.pollEvent()) {
            const mandel::View before = explorer.view;
            bool view_changed = false;
            bool settings_changed = false;
            if (event->is<sf::Event::Closed>()) {
                window.close();
            } else if (const auto* resized = event->getIf<sf::Event::Resized>()) {
                width = std::max(1U, resized->size.x);
                height = std::max(1U, resized->size.y);
                window.setView(
                    sf::View(sf::FloatRect({ 0.F, 0.F }, { static_cast<float>(width), static_cast<float>(height) })));
                if (!texture.resize({ width, height }))
                    return 1;
                frame.assign(static_cast<std::size_t>(width) * height * 4, 0);
                for (std::size_t i = 3; i < frame.size(); i += 4)
                    frame[i] = 255;
                texture.update(frame.data());
                start_picture();
            } else if (const auto* key = event->getIf<sf::Event::KeyPressed>()) {
                using Key = sf::Keyboard::Key;
                switch (key->code) {
                case Key::Escape:
                    window.close();
                    break;
                case Key::W:
                    explorer.zoom(mandel::zoom_in_key);
                    view_changed = true;
                    break;
                case Key::S:
                    explorer.zoom(1 / mandel::zoom_out_key);
                    view_changed = true;
                    break;
                case Key::Left:
                    explorer.pan(-1, 0);
                    view_changed = true;
                    break;
                case Key::Right:
                    explorer.pan(1, 0);
                    view_changed = true;
                    break;
                case Key::Up:
                    explorer.pan(0, 1);
                    view_changed = true;
                    break;
                case Key::Down:
                    explorer.pan(0, -1);
                    view_changed = true;
                    break;
                case Key::LBracket:
                    explorer.change_limit(-1);
                    settings_changed = true;
                    break;
                case Key::RBracket:
                    explorer.change_limit(1);
                    settings_changed = true;
                    break;
                case Key::R:
                    explorer.reset();
                    view_changed = true;
                    settings_changed = true;
                    break;
                case Key::C:
                    explorer.cycle_colouring(key->shift ? -1 : 1);
                    settings_changed = true;
                    break;
                case Key::A:
                    explorer.cycle_samples();
                    settings_changed = true;
                    break;
                case Key::O:
                    show_overlay = !show_overlay;
                    break;
                case Key::H:
                    show_help = !show_help;
                    break;
                case Key::P: {
                    const std::string name = timestamp_name();
                    message = save_png(frame, width, height, name) ? "Saved " + name : "Could not save " + name;
                    message_clock.restart();
                    break;
                }
                case Key::F:
                    fullscreen = !fullscreen;
                    open_window();
                    if (!texture.resize({ width, height }))
                        return 1;
                    frame.assign(static_cast<std::size_t>(width) * height * 4, 0);
                    for (std::size_t i = 3; i < frame.size(); i += 4)
                        frame[i] = 255;
                    texture.update(frame.data());
                    start_picture();
                    break;
                default:
                    break;
                }
            } else if (const auto* down = event->getIf<sf::Event::MouseButtonPressed>()) {
                if (down->button == sf::Mouse::Button::Left) {
                    dragging = true;
                    moved = false;
                    press = last = down->position;
                }
            } else if (const auto* move = event->getIf<sf::Event::MouseMoved>()) {
                if (dragging) {
                    const auto dx = move->position.x - press.x;
                    const auto dy = move->position.y - press.y;
                    if (moved || dx * dx + dy * dy > 16) { // 4 pixels: from here on it is a drag, not a click
                        moved = true;
                        explorer.drag(move->position.x - last.x, move->position.y - last.y, width, height);
                        view_changed = true;
                    }
                    last = move->position;
                }
            } else if (const auto* up = event->getIf<sf::Event::MouseButtonReleased>()) {
                if (up->button == sf::Mouse::Button::Left && dragging) {
                    dragging = false;
                    if (!moved) {
                        explorer.go_to(mandel::point_at(explorer.view, press.x, press.y, width, height));
                        view_changed = true;
                    }
                }
            } else if (const auto* wheel = event->getIf<sf::Event::MouseWheelScrolled>()) {
                if (wheel->wheel == sf::Mouse::Wheel::Vertical && wheel->delta != 0) {
                    const auto anchor =
                        mandel::point_at(explorer.view, wheel->position.x, wheel->position.y, width, height);
                    explorer.zoom(wheel->delta > 0 ? mandel::wheel_factor : 1 / mandel::wheel_factor, anchor);
                    view_changed = true;
                }
            }
            if (view_changed)
                change_view(before);
            else if (settings_changed)
                start_picture();
        }
        if (!window.isOpen())
            break;

        // put finished tiles on the screen
        for (auto& tile : renderer.take()) {
            const auto columns = (width + mandel::tile_size - 1) / mandel::tile_size;
            const std::size_t index =
                static_cast<std::size_t>(tile.tile.y / mandel::tile_size) * columns + tile.tile.x / mandel::tile_size;
            ++tiles_done;
            if (index >= tile_pass.size() || static_cast<int>(tile.pass) < tile_pass[index])
                continue;
            tile_pass[index] = static_cast<int>(tile.pass);
            for (unsigned row = 0; row < tile.tile.height; ++row)
                std::copy_n(tile.rgba.begin() + static_cast<std::ptrdiff_t>(row) * tile.tile.width * 4,
                            static_cast<std::ptrdiff_t>(tile.tile.width) * 4,
                            frame.begin() + (static_cast<std::ptrdiff_t>(tile.tile.y + row) * width + tile.tile.x) * 4);
            texture.update(tile.rgba.data(), { tile.tile.width, tile.tile.height }, { tile.tile.x, tile.tile.y });
        }
        progress = std::min(1.0, static_cast<double>(tiles_done) / static_cast<double>(tiles_total));
        if (!renderer.busy() && progress < 1)
            progress = 1;
        if (progress >= 1) {
            if (const auto times = renderer.pass_times_ms(); !times.empty() && times.back() > 0)
                render_ms = times.back();
        }

        ++frames;
        if (const float seconds = fps_clock.getElapsedTime().asSeconds(); seconds >= 0.5F) {
            fps = frames / static_cast<double>(seconds);
            frames = 0;
            fps_clock.restart();
        }

        window.clear();
        window.draw(sf::Sprite(texture));
        if (show_overlay) {
            mandel::Status status;
            status.fps = fps;
            status.frame_ms = frame_ms;
            status.limit = explorer.limit;
            status.magnification = static_cast<double>(explorer.magnification());
            status.colouring = explorer.colouring;
            status.samples = explorer.samples;
            status.threads = renderer.threads();
            status.progress = progress;
            status.render_ms = render_ms;
            status.centre = explorer.view.centre;
            text.draw(window, mandel::status_lines(status), { 0.F, 0.F });
        }
        if (show_help)
            text.draw(window, mandel::help_lines(),
                      { static_cast<float>(width) / 2 - 150.F, static_cast<float>(height) / 4 });
        if (!message.empty() && message_clock.getElapsedTime().asSeconds() < 3.F)
            text.draw(window, { message }, { 0.F, static_cast<float>(height) - 34.F });
        frame_ms = milliseconds_since(frame_start);
        window.display();
    }
}
