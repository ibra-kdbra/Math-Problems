// QtTest suite for NumberTheoryEngine: known values, edge cases, input parsing, recorded steps,
// export and lifetime.
// Build and run: cmake -S . -B build && cmake --build build && ctest --test-dir build

#include <QtTest>
#include <QGuiApplication>
#include <QSignalSpy>
#include <QTemporaryDir>

#include <climits>
#include <cstdint>
#include <numeric>

#include "core/NumberTheoryEngine.h"

__extension__ typedef __int128 int128;  // GCC/Clang extension, as in the engine

class TestEngine : public QObject
{
    Q_OBJECT

private:
    NumberTheoryEngine engine;

    static long long value(const std::unique_ptr<AlgorithmResult>& r) { return r->getMainResult().toLongLong(); }
    static bool failed(const std::unique_ptr<AlgorithmResult>& r) { return r->getStatus() != ResultStatus::Success; }
    static bool invalidInput(const std::unique_ptr<AlgorithmResult>& r) { return r->getStatus() == ResultStatus::InvalidInput; }
    static QStringList stepResults(const std::unique_ptr<AlgorithmResult>& r)
    {
        QStringList list;
        for (const auto& step : r->getExecutionSteps()) list << step.result;
        return list;
    }

    // Runs an asynchronous call and returns the map that computationFinished delivers.
    QVariantMap finished(const std::function<void()>& call)
    {
        QSignalSpy spy(&engine, &NumberTheoryEngine::computationFinished);
        call();
        if (spy.isEmpty() && !spy.wait(10000)) return {};
        return spy.takeFirst().at(0).toMap();
    }

private slots:
    void lcmSumKnownValues()
    {
        QCOMPARE(value(engine.computeLCMSum(1)), 1LL);
        QCOMPARE(value(engine.computeLCMSum(5)), 55LL);   // 5 + 10 + 15 + 20 + 5
        QCOMPARE(value(engine.computeLCMSum(6)), 66LL);
        QCOMPARE(value(engine.computeLCMSum(12)), 468LL);
    }

    void lcmSumMatchesBruteForce()
    {
        for (long long n = 1; n <= 300; ++n) {
            int128 expected = 0;
            for (long long i = 1; i <= n; ++i)
                expected += static_cast<int128>(i) / std::gcd(i, n) * n;
            QCOMPARE(value(engine.computeLCMSum(n)), static_cast<long long>(expected));
        }
        QVERIFY(failed(engine.computeLCMSum(0)));
        QVERIFY(failed(engine.computeLCMSum(LLONG_MAX)));  // does not fit: an error, not a wrong value
    }

    void fibonacci()
    {
        const std::vector<long long> unused;
        QCOMPARE(value(engine.computeMatrixExponentiation(unused, 0)), 0LL);
        QCOMPARE(value(engine.computeMatrixExponentiation(unused, 1)), 1LL);
        QCOMPARE(value(engine.computeMatrixExponentiation(unused, 10)), 55LL);
        QCOMPARE(value(engine.computeMatrixExponentiation(unused, 92)), 7540113804746346429LL);  // largest in 64 bits
        QVERIFY(failed(engine.computeMatrixExponentiation(unused, 93)));
        QVERIFY(failed(engine.computeMatrixExponentiation(unused, -1)));
        // consecutive values satisfy the recurrence
        for (long long n = 2; n <= 92; ++n)
            QCOMPARE(value(engine.computeMatrixExponentiation(unused, n)),
                     value(engine.computeMatrixExponentiation(unused, n - 1)) +
                         value(engine.computeMatrixExponentiation(unused, n - 2)));
    }

    void generalRecurrences()
    {
        // Brute force: iterate the recurrence directly.
        auto brute = [](const std::vector<long long>& c, const std::vector<long long>& init, long long n, long long m) {
            std::vector<int128> a(init.begin(), init.end());
            while (static_cast<long long>(a.size()) <= n) {
                int128 next = 0;
                for (size_t i = 0; i < c.size(); ++i) next += c[i] * a[a.size() - 1 - i];
                a.push_back(m ? ((next % m) + m) % m : next);
            }
            int128 v = a[n];
            return static_cast<long long>(m ? ((v % m) + m) % m : v);
        };
        const struct { std::vector<long long> c, init; } cases[] = {
            {{1, 1}, {0, 1}},           // Fibonacci
            {{1, 1, 1}, {0, 0, 1}},     // Tribonacci
            {{2, 3}, {0, 1}},           // a(n) = 2a(n-1) + 3a(n-2): non-symmetric companion matrix
            {{2, 3}, {5, -7}},
            {{0, 1}, {4, 9}},           // period 2
            {{-1, 2, 5}, {1, 1, 2}},    // negative coefficient
        };
        for (const auto& t : cases) {
            for (long long n = 0; n <= 35; ++n) {
                QCOMPARE(value(engine.computeMatrixExponentiation(t.c, n, t.init)), brute(t.c, t.init, n, 0));
                QCOMPARE(value(engine.computeMatrixExponentiation(t.c, n, t.init, 1000000007)), brute(t.c, t.init, n, 1000000007));
            }
        }
        QVERIFY(value(engine.computeMatrixExponentiation({2, 3}, 10)) != value(engine.computeMatrixExponentiation({1, 1}, 10)));
        // Large n needs the modulus; known value F(10^18) mod 1e9+7 = 209783453
        QCOMPARE(value(engine.computeMatrixExponentiation({1, 1}, 1000000000000000000LL, {0, 1}, 1000000007)), 209783453LL);
        QVERIFY(failed(engine.computeMatrixExponentiation({1, 1}, 1000, {0, 1})));       // F(1000) needs a modulus
        QVERIFY(invalidInput(engine.computeMatrixExponentiation({1, 1}, 5, {0})));       // wrong number of initial terms
        QVERIFY(invalidInput(engine.computeMatrixExponentiation({1, 1}, 5, {0, 1}, -3)));
        const auto r = engine.computeMatrixExponentiation({2, 3}, 4, {0, 1});
        QCOMPARE(r->getDetails()["matrix"].toList().size(), 2);
        QCOMPARE(r->getInputParameters()["coefficients"].toString(), QString("2, 3"));
    }

    void modularExponentiation()
    {
        QCOMPARE(value(engine.computeModularExponentiation(2, 10, 1000)), 24LL);
        QCOMPARE(value(engine.computeModularExponentiation(-2, 3, 5)), 2LL);   // -8 = 2 (mod 5)
        QCOMPARE(value(engine.computeModularExponentiation(0, 0, 7)), 1LL);    // empty product
        QCOMPARE(value(engine.computeModularExponentiation(12345, 678, 1)), 0LL);
        // moduli beyond 2^32 need 128-bit products (expected values from Python's pow)
        QCOMPARE(value(engine.computeModularExponentiation(123456789, 987654321, 4294967311LL)), 2853010234LL);
        QCOMPARE(value(engine.computeModularExponentiation((1LL << 61) - 1 + 12345, (1LL << 40) + 7, (1LL << 62) - 57)),
                 2797927110043646324LL);
        QVERIFY(failed(engine.computeModularExponentiation(2, 3, 0)));
        QVERIFY(failed(engine.computeModularExponentiation(2, -3, 5)));
    }

    void gcdSignsAndExtremes()
    {
        QCOMPARE(value(engine.computeGCD(4, -6)), 2LL);
        QCOMPARE(value(engine.computeGCD(-4, -6)), 2LL);
        QCOMPARE(value(engine.computeGCD(0, 0)), 0LL);
        QCOMPARE(value(engine.computeGCD(LLONG_MIN, -1)), 1LL);           // no SIGFPE
        QCOMPARE(value(engine.computeGCD(LLONG_MIN, 6)), 2LL);
        QVERIFY(failed(engine.computeGCD(LLONG_MIN, 0)));                 // 2^63 does not fit
        for (long long a : {0LL, 1LL, -1LL, 99LL, -99LL, 78LL, LLONG_MAX, LLONG_MIN + 1, 1LL << 40}) {
            for (long long b : {0LL, 1LL, -1LL, 78LL, -78LL, 12LL, LLONG_MAX, -(1LL << 40)}) {
                const auto r = engine.computeExtendedGCD(a, b);
                QVERIFY(!failed(r));
                const QVariantMap m = r->getMainResult().toMap();
                const long long g = m["gcd"].toLongLong();
                QVERIFY(g >= 0);
                QCOMPARE(static_cast<unsigned long long>(g), static_cast<unsigned long long>(std::gcd(static_cast<int128>(a) < 0 ? -static_cast<int128>(a) : a, static_cast<int128>(b) < 0 ? -static_cast<int128>(b) : b)));
                QVERIFY(static_cast<int128>(a) * m["x"].toLongLong() + static_cast<int128>(b) * m["y"].toLongLong() == g);
            }
        }
    }

    void modularInverse()
    {
        QCOMPARE(value(engine.computeModularInverse(3, 11)), 4LL);
        QCOMPARE(value(engine.computeModularInverse(-3, 11)), 7LL);
        QCOMPARE(value(engine.computeModularInverse(3, 1000000007)), 333333336LL);
        QCOMPARE(value(engine.computeModularInverse(5, 1)), 0LL);
        QVERIFY(failed(engine.computeModularInverse(2, 4)));
        QCOMPARE(engine.computeModularInverse(2, 4)->getStatus(), ResultStatus::Error);  // no inverse exists
        QVERIFY(invalidInput(engine.computeModularInverse(1, 0)));                       // no SIGFPE
        QVERIFY(invalidInput(engine.computeModularInverse(1, -5)));
    }

    void domainChecks()
    {
        QVERIFY(invalidInput(engine.checkCubeFree(0)));
        QVERIFY(invalidInput(engine.checkCubeFree(-8)));
        QVERIFY(invalidInput(engine.computeDivisorFunction(0)));
        QVERIFY(invalidInput(engine.computeEulerTotient(0)));
        QVERIFY(invalidInput(engine.computeLCMSum(-1)));
        QCOMPARE(engine.checkCubeFree(1)->getMainResult().toBool(), true);
        QCOMPARE(engine.checkCubeFree(12)->getMainResult().toBool(), true);
        QCOMPARE(engine.checkCubeFree(16)->getMainResult().toBool(), false);
        QCOMPARE(engine.checkCubeFree(LLONG_MAX)->getMainResult().toBool(), true);   // 7^2 * 73 * 127 * 337 * 92737 * 649657
        QCOMPARE(value(engine.computeDivisorFunction(1)), 1LL);
        QCOMPARE(value(engine.computeDivisorFunction(12)), 6LL);
        QCOMPARE(value(engine.computeEulerTotient(1)), 1LL);
        QCOMPARE(value(engine.computeEulerTotient(12)), 4LL);
        QCOMPARE(engine.testPrimality(-7)->getMainResult().toBool(), false);
        QCOMPARE(engine.testPrimality(2)->getMainResult().toBool(), true);
        QCOMPARE(engine.testPrimality(999999999989LL)->getMainResult().toBool(), true);   // largest 12-digit prime
        QCOMPARE(engine.testPrimality(999999999989LL * 3)->getDetails()["smallestFactor"].toLongLong(), 3LL);
    }

    void recordedSteps()
    {
        QCOMPARE(stepResults(engine.computeGCD(48, 18)),
                 QStringList({"48 = 2 × 18 + 12", "18 = 1 × 12 + 6", "12 = 2 × 6 + 0", "gcd(48, 18) = 6"}));
        const auto divisors = engine.computeDivisorFunction(12);
        QVariantList expected{1LL, 2LL, 3LL, 4LL, 6LL, 12LL};
        QCOMPARE(divisors->getDetails()["divisors"].toList(), expected);
        QVERIFY(stepResults(divisors).contains("1, 2, 3, 4, 6, 12"));
        // every successful computation records at least one step
        const std::unique_ptr<AlgorithmResult> results[] = {
            engine.computeExtendedGCD(99, 78), engine.computeModularInverse(3, 11),
            engine.computeModularExponentiation(2, 10, 1000), engine.testPrimality(17), engine.generatePrimes(100),
            engine.computeEulerTotient(12), engine.computeMatrixExponentiation({1, 1}, 10), engine.checkCubeFree(16),
            engine.computeLCMSum(5)};
        for (const auto& r : results) {
            QVERIFY(!failed(r));
            QVERIFY2(!r->getExecutionSteps().isEmpty(), qPrintable(r->getAlgorithmName()));
        }
        QCOMPARE(engine.computeDivisorFunction(12)->formatResult(), QString("d(n) = 6"));
        // long runs are capped
        QVERIFY(engine.generatePrimes(10000000)->getExecutionSteps().size() <= AlgorithmResult::MaxExecutionSteps + 1);
    }

    void sieve()
    {
        QCOMPARE(engine.generatePrimes(-5)->getMainResult().toList().size(), 0);
        QCOMPARE(engine.generatePrimes(1)->getMainResult().toList().size(), 0);
        const QVariantList small = engine.generatePrimes(30)->getMainResult().toList();
        QCOMPARE(small.size(), 10);
        QCOMPARE(small.last().toLongLong(), 29LL);
        QCOMPARE(engine.generatePrimes(1000000)->getMainResult().toList().size(), 78498);  // pi(10^6)
        QVERIFY(failed(engine.generatePrimes(10000001)));
    }

    void parsesTextExactly()
    {
        // 2^53 + 1 = 9007199254740993 is divisible by 3; a JavaScript number would round it to 2^53.
        QVariantMap r = finished([&] { engine.computeGCDAsync("9007199254740993", "3"); });
        QCOMPARE(r["statusString"].toString(), QString("Success"));
        QCOMPARE(r["mainResult"].toLongLong(), 3LL);
        QCOMPARE(r["inputParameters"].toMap()["a"].toString(), QString("9007199254740993"));  // text, not a double

        r = finished([&] { engine.computeGCDAsync("", "3"); });
        QCOMPARE(r["statusString"].toString(), QString("Invalid Input"));
        QVERIFY(r["errorMessage"].toString().contains("a"));

        r = finished([&] { engine.computeEulerTotientAsync("12abc"); });
        QCOMPARE(r["statusString"].toString(), QString("Invalid Input"));

        r = finished([&] { engine.computeLCMSumAsync("99999999999999999999"); });
        QVERIFY(r["errorMessage"].toString().contains("64-bit"));

        r = finished([&] { engine.computeModularInverseAsync("1", "0"); });
        QCOMPARE(r["statusString"].toString(), QString("Invalid Input"));

        r = finished([&] { engine.checkCubeFreeAsync("-8"); });
        QCOMPARE(r["statusString"].toString(), QString("Invalid Input"));

        r = finished([&] { engine.computeMatrixExponentiationAsync("2, 3", "0 1", "10", ""); });
        QCOMPARE(r["mainResult"].toLongLong(), 14762LL);   // 0, 1, 2, 7, 20, 61, ...: (3^10 - 1) / 4
    }

    void exportFiles()
    {
        QTemporaryDir dir;
        QVERIFY(dir.isValid());
        const QVariantMap r = finished([&] { engine.computeGCDAsync("9007199254740993", "3"); });
        const int id = r["id"].toInt();
        QVERIFY(id > 0);

        const QString md = dir.filePath("gcd.md");
        QCOMPARE(engine.exportResult(id, QUrl::fromLocalFile(md)), QString());
        QFile mdFile(md);
        QVERIFY(mdFile.open(QIODevice::ReadOnly));
        const QString text = QString::fromUtf8(mdFile.readAll());
        QVERIFY(text.contains("9007199254740993"));          // input
        QVERIFY(text.contains("GCD = 3"));                   // result
        QVERIFY(text.contains("9007199254740993 = 3002399751580331 × 3 + 0"));  // steps

        const QString json = dir.filePath("gcd.json");
        QCOMPARE(engine.exportResult(id, QUrl::fromLocalFile(json)), QString());
        QFile jsonFile(json);
        QVERIFY(jsonFile.open(QIODevice::ReadOnly));
        const QJsonObject doc = QJsonDocument::fromJson(jsonFile.readAll()).object();
        QCOMPARE(doc["result"].toInteger(), 3);
        QCOMPARE(doc["input"].toObject()["a"].toInteger(), 9007199254740993LL);
        QVERIFY(doc["steps"].toArray().size() >= 2);

        const QString pdf = dir.filePath("gcd.pdf");
        QCOMPARE(engine.exportResult(id, QUrl::fromLocalFile(pdf)), QString());
        QFile pdfFile(pdf);
        QVERIFY(pdfFile.open(QIODevice::ReadOnly));
        QVERIFY(pdfFile.read(5) == "%PDF-");

        QVERIFY(!engine.exportResult(-1, QUrl::fromLocalFile(md)).isEmpty());                      // unknown result
        QVERIFY(!engine.exportResult(id, QUrl::fromLocalFile(dir.filePath("no/such/dir/x.md"))).isEmpty());
    }

    void destroyWhileComputing()
    {
        // The engine must wait for its background tasks instead of leaving them a dangling pointer.
        auto* busy = new NumberTheoryEngine;
        busy->generatePrimesAsync("10000000");
        busy->computeLCMSumAsync("1000000000000");
        delete busy;
        QVERIFY(true);
    }
};

int main(int argc, char** argv)
{
    // PDF export lays out text, which needs a QGuiApplication; offscreen needs no display.
    if (qEnvironmentVariableIsEmpty("QT_QPA_PLATFORM"))
        qputenv("QT_QPA_PLATFORM", "offscreen");
    QGuiApplication app(argc, argv);
    TestEngine test;
    return QTest::qExec(&test, argc, argv);
}

#include "test_engine.moc"
