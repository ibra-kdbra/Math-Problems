#include "MandelbrotMath.hpp"

#include "FontData.hpp"

#include <SFML/Graphics/Color.hpp>
#include <SFML/Graphics/Font.hpp>
#include <SFML/Graphics/Image.hpp>
#include <SFML/Graphics/RenderWindow.hpp>
#include <SFML/Graphics/Sprite.hpp>
#include <SFML/Graphics/Text.hpp>
#include <SFML/Graphics/Texture.hpp>
#include <SFML/System/Clock.hpp>
#include <SFML/Window/Event.hpp>
#include <SFML/Window/Keyboard.hpp>
#include <SFML/Window/VideoMode.hpp>
#include <SFML/Window/WindowEnums.hpp>

#include <algorithm>
#include <exception>
#include <iomanip>
#include <iostream>
#include <optional>
#include <sstream>
#include <stdexcept>
#include <thread>
#include <vector>

using mandelbrot::Complex;

namespace {
auto run() -> int
{
    constexpr auto length = 600U;
    constexpr auto initial_origin = Complex(-0.5, 0);
    constexpr auto initial_extent = Complex::value_type(2.5);
    constexpr auto initial_max_iterations = 250;
    constexpr auto max_extent = 4 * initial_extent;

    auto image = sf::Image({ length, length });

    auto origin = initial_origin;
    auto extent = initial_extent;
    auto max_iterations = initial_max_iterations;
    auto threads = std::vector<std::thread>(mandelbrot::thread_count(std::thread::hardware_concurrency()));
    auto clock = sf::Clock();
    auto recalculate = true;
    auto texture = sf::Texture();
    auto font = sf::Font();
    // The font is compiled into the program (see CMakeLists.txt), so the binary can be moved freely.
    if (!font.openFromMemory(font_data.data(), font_data.size()))
        throw std::runtime_error("failed to load the built-in font");

    auto text = sf::Text(font, "", 24);
    text.setFillColor(sf::Color::White);
    text.setOutlineThickness(2);
    text.setOutlineColor(sf::Color::Black);
    text.setPosition({ 10, 5 });

    const auto render_rows
        = [&image, &extent, &origin, &max_iterations](const unsigned index, const unsigned count) noexcept {
              mandelbrot::for_each_row(index, count, length, [&](const unsigned row) {
                  for (unsigned column = 0; column < length; ++column) {
                      const auto rgb = mandelbrot::color(
                          mandelbrot::calculate(mandelbrot::pixel_to_complex(column, row, length, extent, origin),
                                                max_iterations),
                          max_iterations);
                      image.setPixel({ column, row }, sf::Color(rgb.r, rgb.g, rgb.b));
                  }
              });
          };

    auto window
        = sf::RenderWindow(sf::VideoMode({ length, length }), "Mandelbrot", sf::Style::Default ^ sf::Style::Resize);
    window.setFramerateLimit(60);
    while (window.isOpen()) {
        while (const std::optional event = window.pollEvent()) {
            if (event->is<sf::Event::Closed>()) {
                window.close();
            } else if (const auto* key = event->getIf<sf::Event::KeyPressed>()) {
                switch (key->scancode) {
                case sf::Keyboard::Scan::Escape:
                    window.close();
                    break;
                case sf::Keyboard::Scan::Up:
                    origin = { origin.real(), origin.imag() + extent / 25 };
                    break;
                case sf::Keyboard::Scan::Down:
                    origin = { origin.real(), origin.imag() - extent / 25 };
                    break;
                case sf::Keyboard::Scan::Left:
                    origin = { origin.real() - extent / 25, origin.imag() };
                    break;
                case sf::Keyboard::Scan::Right:
                    origin = { origin.real() + extent / 25, origin.imag() };
                    break;
                case sf::Keyboard::Scan::W:
                    extent /= 1.5;
                    break;
                case sf::Keyboard::Scan::S:
                    extent = std::min(extent * 1.2, max_extent);
                    break;
                case sf::Keyboard::Scan::R:
                    origin = initial_origin;
                    extent = initial_extent;
                    max_iterations = initial_max_iterations;
                    break;
                case sf::Keyboard::Scan::RBracket:
                    max_iterations += 25;
                    break;
                case sf::Keyboard::Scan::LBracket:
                    max_iterations = std::max(max_iterations - 25, 25);
                    break;
                default:
                    break;
                }
                recalculate = true;
            } else if (const auto* click = event->getIf<sf::Event::MouseButtonPressed>()) {
                origin += extent
                    * Complex(double(click->position.x) / double(window.getSize().x) - 0.5,
                              -double(click->position.y) / double(window.getSize().y) + 0.5);
                recalculate = true;
            } else if (const auto* wheel = event->getIf<sf::Event::MouseWheelScrolled>()) {
                if (wheel->delta > 0)
                    extent /= 1.2;
                else if (wheel->delta < 0)
                    extent = std::min(extent * 1.2, max_extent);
                recalculate = true;
            }
        }

        window.clear();

        if (recalculate) {
            recalculate = false;

            const auto count = static_cast<unsigned>(threads.size());
            for (unsigned i = 0; i < count; ++i)
                threads[i] = std::thread(render_rows, i, count);
            for (auto& thread : threads)
                thread.join();

            if (!texture.loadFromImage(image))
                throw std::runtime_error("failed to load the image into a texture");
        }

        window.draw(sf::Sprite(texture));
        window.draw(text);
        window.display();

        auto text_builder = std::ostringstream();
        text_builder << std::setw(2) << int(1 / clock.restart().asSeconds()) << " fps\n";
        text_builder << max_iterations << " iters\n";
        text_builder << std::setprecision(1) << std::scientific << initial_extent / extent << '\n';
        text.setString(text_builder.str());
    }
    return 0;
}
}

int main()
{
    try {
        return run();
    } catch (const std::exception& error) {
        std::cerr << "mandelbrot: " << error.what() << '\n';
        return 1;
    }
}
