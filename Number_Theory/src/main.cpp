#include <QGuiApplication>
#include <QQmlApplicationEngine>
#include <QTranslator>
#include <QLocale>
#include <QDebug>

#include "core/NumberTheoryEngine.h"

int main(int argc, char *argv[])
{
    QGuiApplication app(argc, argv);

    // Set application properties
    app.setApplicationName("Number Theory Explorer");
    app.setApplicationVersion("1.0.0");
    app.setOrganizationName("Math-Problems");
    app.setOrganizationDomain("math-problems.local");

    // Register the engine with QML (results reach QML as plain maps, see AlgorithmResult::toVariantMap)
    qmlRegisterType<NumberTheoryEngine>("NumberTheory", 1, 0, "NumberTheoryEngine");

    // Create QML application engine
    QQmlApplicationEngine engine;

    // Load translations if available
    QTranslator translator;
    const QStringList uiLanguages = QLocale::system().uiLanguages();
    for (const QString &locale : uiLanguages) {
        const QString baseName = "NumberTheoryGUI_" + QLocale(locale).name();
        if (translator.load(":/i18n/" + baseName)) {
            app.installTranslator(&translator);
            break;
        }
    }

    // Load main QML file
    engine.load(QUrl("qrc:/qml/main.qml"));

    if (engine.rootObjects().isEmpty()) {
        qCritical() << "Failed to load main.qml";
        return -1;
    }

    return app.exec();
}
