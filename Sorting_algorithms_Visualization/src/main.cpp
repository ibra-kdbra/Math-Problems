// Sorting Visualization: animates six sorting algorithms on a row of shuffled columns.
//
// Every option has a control in the window; the options exist to open the window in a given state
// (for demonstrations and for recording the preview clips).

#include "sort_window.hpp"

#include <QApplication>
#include <QCommandLineParser>
#include <QStringList>
#include <QTimer>

#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <optional>
#include <string_view>

namespace {

[[noreturn]] void fail(const QString& message)
{
    std::fprintf(stderr, "SortingVisualization: %s\n", qPrintable(message));
    std::exit(2);
}

int intOption(const QCommandLineParser& parser, const QCommandLineOption& option, int low, int high)
{
    bool ok = false;
    const int value = parser.value(option).toInt(&ok);
    if (!ok || value < low || value > high)
        fail(QStringLiteral("--%1 must be an integer from %2 to %3").arg(option.names().constFirst()).arg(low).arg(high));
    return value;
}

}  // namespace

int main(int argc, char* argv[])
{
    QApplication app(argc, argv);
    QApplication::setApplicationName(QStringLiteral("SortingVisualization"));

    QStringList names;
    for (const sortvis::AlgorithmInfo& info : sortvis::kAlgorithms)
        names << QString::fromLatin1(info.option.data(), static_cast<int>(info.option.size()));

    QCommandLineParser parser;
    parser.setApplicationDescription(QStringLiteral("Animates sorting algorithms on shuffled columns."));
    parser.addHelpOption();
    const QCommandLineOption algorithmOption(QStringLiteral("algorithm"),
                                             QStringLiteral("Preselected algorithm: %1.").arg(names.join(QStringLiteral(", "))),
                                             QStringLiteral("name"));
    const QCommandLineOption columnsOption(QStringLiteral("columns"),
                                           QStringLiteral("Number of columns (%1 to %2).")
                                               .arg(SortWindow::kMinColumns)
                                               .arg(SortWindow::kMaxColumns),
                                           QStringLiteral("n"));
    const QCommandLineOption delayOption(QStringLiteral("delay"),
                                         QStringLiteral("Pause after each comparison in ms (0 to %1).").arg(SortWindow::kMaxDelayMs),
                                         QStringLiteral("ms"));
    const QCommandLineOption seedOption(QStringLiteral("seed"),
                                        QStringLiteral("Seed for the shuffles (default: std::random_device)."),
                                        QStringLiteral("n"));
    const QCommandLineOption startOption(QStringLiteral("start"), QStringLiteral("Start sorting one second after the window opens."));
    const QCommandLineOption exitOption(QStringLiteral("exit-when-done"),
                                        QStringLiteral("Quit one second after a sort has finished."));
    parser.addOptions({algorithmOption, columnsOption, delayOption, seedOption, startOption, exitOption});
    parser.process(app);

    std::optional<std::uint32_t> seed;
    if (parser.isSet(seedOption)) {
        bool ok = false;
        seed = parser.value(seedOption).toUInt(&ok);
        if (!ok)
            fail(QStringLiteral("--seed must be a non-negative integer below 2^32"));
    }

    SortWindow window(seed);
    if (parser.isSet(algorithmOption)) {
        const QByteArray name = parser.value(algorithmOption).toLatin1();
        const auto algorithm = sortvis::algorithmFromOption(std::string_view(name.constData(), static_cast<std::size_t>(name.size())));
        if (!algorithm)
            fail(QStringLiteral("unknown algorithm '%1' (choose from %2)").arg(parser.value(algorithmOption), names.join(QStringLiteral(", "))));
        window.setAlgorithm(*algorithm);
    }
    if (parser.isSet(columnsOption))
        window.setColumnCount(intOption(parser, columnsOption, SortWindow::kMinColumns, SortWindow::kMaxColumns));
    if (parser.isSet(delayOption))
        window.setDelay(intOption(parser, delayOption, 0, SortWindow::kMaxDelayMs));
    if (parser.isSet(exitOption))
        QObject::connect(&window, &SortWindow::sortSettled, &app, [] { QTimer::singleShot(1000, qApp, &QApplication::quit); });

    window.resize(960, 600);
    window.show();
    if (parser.isSet(startOption))
        QTimer::singleShot(1000, &window, &SortWindow::startSort);
    return app.exec();
}
