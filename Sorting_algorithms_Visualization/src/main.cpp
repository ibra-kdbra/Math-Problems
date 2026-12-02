// Sorting Visualization: animates ten sorting algorithms on a row of columns.
//
// Every option has a control in the window; the options exist to open the window in a given state
// (for demonstrations and for recording the preview clips).

#include "sort_window.hpp"

#include "bar_canvas.hpp"

#include <QApplication>
#include <QCommandLineParser>
#include <QImage>
#include <QStringList>
#include <QTimer>
#include <QtGlobal>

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
#if QT_VERSION < QT_VERSION_CHECK(6, 0, 0)
    // Qt 6 scales for high-DPI screens by itself; Qt 5 has to be asked.
    QCoreApplication::setAttribute(Qt::AA_EnableHighDpiScaling);
    QCoreApplication::setAttribute(Qt::AA_UseHighDpiPixmaps);
#endif
    // --help and --version only print text: do not insist on a display for them.
    for (int i = 1; i < argc; ++i) {
        const std::string_view argument(argv[i]);
        if ((argument == "-h" || argument == "--help" || argument == "--version") && !qEnvironmentVariableIsSet("QT_QPA_PLATFORM"))
            qputenv("QT_QPA_PLATFORM", "offscreen");
    }
    QApplication app(argc, argv);
    QApplication::setApplicationName(QStringLiteral("SortingVisualization"));
    QApplication::setApplicationVersion(QStringLiteral("2.1"));

    QStringList names;
    for (const sortvis::AlgorithmInfo& info : sortvis::kAlgorithms)
        names << QString::fromLatin1(info.option.data(), static_cast<int>(info.option.size()));

    QCommandLineParser parser;
    parser.setApplicationDescription(QStringLiteral("Animates sorting algorithms on shuffled columns."));
    parser.addHelpOption();
    parser.addVersionOption();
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
    QStringList orderNames;
    for (const sortvis::OrderInfo& info : sortvis::kOrders)
        orderNames << QString::fromLatin1(info.option.data(), static_cast<int>(info.option.size()));
    const QCommandLineOption orderOption(QStringLiteral("order"),
                                         QStringLiteral("Initial order: %1 (default random).").arg(orderNames.join(QStringLiteral(", "))),
                                         QStringLiteral("name"));
    const QCommandLineOption colourOption({QStringLiteral("colour"), QStringLiteral("color")},
                                          QStringLiteral("Colour the columns by height instead of one colour."));
    const QCommandLineOption pausedOption(QStringLiteral("paused"),
                                          QStringLiteral("Start the sort paused; step with N or the Step button."));
    const QCommandLineOption noAnimationOption(QStringLiteral("no-animation"),
                                               QStringLiteral("Draw every column at its final height at once (no sliding or fading)."));
    const QCommandLineOption screenshotOption(QStringLiteral("screenshot"),
                                              QStringLiteral("Save the window to a PNG file and quit."), QStringLiteral("file"));
    const QCommandLineOption afterOption(QStringLiteral("after"),
                                         QStringLiteral("With --screenshot: wait this many ms after the window opens (default 1500)."),
                                         QStringLiteral("ms"));
    const QCommandLineOption startOption(QStringLiteral("start"), QStringLiteral("Start sorting one second after the window opens."));
    const QCommandLineOption exitOption(QStringLiteral("exit-when-done"),
                                        QStringLiteral("Quit one second after a sort has finished."));
    parser.addOptions({algorithmOption, orderOption, columnsOption, delayOption, seedOption, colourOption, pausedOption,
                       noAnimationOption, startOption, exitOption, screenshotOption, afterOption});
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
    if (parser.isSet(orderOption)) {
        const QByteArray name = parser.value(orderOption).toLatin1();
        const auto order = sortvis::orderFromOption(std::string_view(name.constData(), static_cast<std::size_t>(name.size())));
        if (!order)
            fail(QStringLiteral("unknown order '%1' (choose from %2)").arg(parser.value(orderOption), orderNames.join(QStringLiteral(", "))));
        window.setOrder(*order);
    }
    if (parser.isSet(colourOption))
        window.setColourByHeight(true);
    if (parser.isSet(noAnimationOption))
        window.canvas()->setAnimated(false);
    if (parser.isSet(pausedOption))
        window.setPaused(true);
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
    if (parser.isSet(screenshotOption)) {
        const int after = parser.isSet(afterOption) ? intOption(parser, afterOption, 0, 600000) : 1500;
        const QString file = parser.value(screenshotOption);
        QTimer::singleShot(after, &window, [&window, &app, file] {
            const bool saved = window.grab().save(file, "PNG");
            if (!saved)
                std::fprintf(stderr, "SortingVisualization: cannot write %s\n", qPrintable(file));
            app.exit(saved ? 0 : 1);
        });
    }
    return app.exec();
}
