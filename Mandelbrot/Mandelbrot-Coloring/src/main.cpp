// Mandelbrot Coloring: an SFML 3 window that renders the Mandelbrot set on every hardware thread and
// colours escape counts around the HSV colour wheel.

#include "controls.hpp"
#include "fractal.hpp"
#include "pixel_font.hpp"

#include <SFML/Graphics.hpp>

#include <algorithm>
#include <cstddef>
#include <cstdint>
#include <optional>
#include <string>
#include <thread>
#include <vector>

namespace {

using mandel::glyph_height;
using mandel::glyph_width;

constexpr unsigned window_size = 600;
constexpr float cell = 2.F;            // screen pixels per font cell
constexpr float line_height = 9 * cell; // 7 cells of glyph and 2 of spacing
constexpr float margin = 8.F;

// Appends two triangles covering the rectangle (x, y, w, h).
void add_rectangle(sf::VertexArray& vertices, const float x, const float y, const float w, const float h,
                   const sf::Color colour)
{
    const sf::Vector2f a { x, y };
    const sf::Vector2f b { x + w, y };
    const sf::Vector2f c { x + w, y + h };
    const sf::Vector2f d { x, y + h };
    for (const auto corner : { a, b, c, a, c, d })
        vertices.append(sf::Vertex { corner, colour });
}

// Builds the overlay: a translucent box with one line of pixel-font text per entry.
sf::VertexArray overlay(const std::vector<std::string>& lines)
{
    sf::VertexArray vertices(sf::PrimitiveType::Triangles);
    std::size_t longest = 0;
    for (const auto& line : lines)
        longest = std::max(longest, line.size());
    const float box_width = static_cast<float>(longest) * (glyph_width + 1) * cell + 2 * margin - cell;
    const float box_height = static_cast<float>(lines.size()) * line_height + 2 * margin - 2 * cell;
    add_rectangle(vertices, 0, 0, box_width, box_height, sf::Color(0, 0, 0, 170));

    float y = margin;
    for (const auto& line : lines) {
        float x = margin;
        for (const char symbol : line) {
            if (const auto* glyph = mandel::find_glyph(symbol)) {
                for (int row = 0; row < glyph_height; ++row)
                    for (int column = 0; column < glyph_width; ++column)
                        if (glyph->rows[static_cast<std::size_t>(row)][static_cast<std::size_t>(column)] == '#')
                            add_rectangle(vertices, x + static_cast<float>(column) * cell,
                                          y + static_cast<float>(row) * cell, cell, cell, sf::Color::White);
            }
            x += (glyph_width + 1) * cell;
        }
        y += line_height;
    }
    return vertices;
}

} // namespace

int main()
{
    sf::RenderWindow window(sf::VideoMode({ window_size, window_size }), "Mandelbrot Coloring",
                            sf::Style::Titlebar | sf::Style::Close);
    window.setFramerateLimit(60);

    sf::Texture texture({ window_size, window_size });
    const sf::Sprite picture(texture);
    std::vector<std::uint8_t> pixels;
    const unsigned workers = mandel::worker_count(std::thread::hardware_concurrency());

    mandel::Explorer explorer;
    bool stale = true; // the view changed since the last render

    sf::Clock fps_clock;
    int frames = 0;
    double fps = 0;

    while (window.isOpen()) {
        while (const std::optional event = window.pollEvent()) {
            if (event->is<sf::Event::Closed>()) {
                window.close();
            } else if (const auto* key = event->getIf<sf::Event::KeyPressed>()) {
                using Key = sf::Keyboard::Key;
                stale = true;
                switch (key->code) {
                case Key::Escape:
                    window.close();
                    break;
                case Key::W:
                    explorer.zoom(mandel::zoom_in_key);
                    break;
                case Key::S:
                    explorer.zoom(1 / mandel::zoom_out_key);
                    break;
                case Key::Left:
                    explorer.pan(-1, 0);
                    break;
                case Key::Right:
                    explorer.pan(1, 0);
                    break;
                case Key::Up:
                    explorer.pan(0, 1);
                    break;
                case Key::Down:
                    explorer.pan(0, -1);
                    break;
                case Key::LBracket:
                    explorer.change_limit(-1);
                    break;
                case Key::RBracket:
                    explorer.change_limit(1);
                    break;
                case Key::R:
                    explorer.reset();
                    break;
                default:
                    stale = false;
                    break;
                }
            } else if (const auto* press = event->getIf<sf::Event::MouseButtonPressed>()) {
                if (press->button == sf::Mouse::Button::Left) {
                    explorer.go_to(mandel::point_at(explorer.view, press->position.x, press->position.y, window_size));
                    stale = true;
                }
            } else if (const auto* wheel = event->getIf<sf::Event::MouseWheelScrolled>()) {
                if (wheel->wheel == sf::Mouse::Wheel::Vertical && wheel->delta != 0) {
                    const auto anchor = mandel::point_at(explorer.view, wheel->position.x, wheel->position.y, window_size);
                    explorer.zoom(wheel->delta > 0 ? mandel::wheel_factor : 1 / mandel::wheel_factor, anchor);
                    stale = true;
                }
            }
        }
        if (!window.isOpen())
            break;

        if (stale) {
            mandel::render(explorer.view, explorer.limit, window_size, pixels, workers);
            texture.update(pixels.data());
            stale = false;
        }

        ++frames;
        if (const float seconds = fps_clock.getElapsedTime().asSeconds(); seconds >= 0.5F) {
            fps = frames / static_cast<double>(seconds);
            frames = 0;
            fps_clock.restart();
        }

        window.clear();
        window.draw(picture);
        window.draw(overlay(mandel::overlay_lines(fps, explorer.limit, static_cast<double>(explorer.magnification()))));
        window.display();
    }
}
