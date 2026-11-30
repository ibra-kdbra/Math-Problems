// QtTest suite for NumberTheoryEngine: known values, edge cases and lifetime.
// Build and run: cmake -S . -B build && cmake --build build && ctest --test-dir build

#include <QtTest>

#include <cstdint>
#include <numeric>

#include "core/NumberTheoryEngine.h"

class TestEngine : public QObject
{
    Q_OBJECT

private:
    NumberTheoryEngine engine;

    static long long value(const std::unique_ptr<AlgorithmResult>& r) { return r->getMainResult().toLongLong(); }
    static bool failed(const std::unique_ptr<AlgorithmResult>& r) { return r->getStatus() == ResultStatus::Error; }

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
            __int128 expected = 0;
            for (long long i = 1; i <= n; ++i)
                expected += static_cast<__int128>(i) / std::gcd(i, n) * n;
            QCOMPARE(value(engine.computeLCMSum(n)), static_cast<long long>(expected));
        }
        QVERIFY(failed(engine.computeLCMSum(0)));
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

    void destroyWhileComputing()
    {
        // The engine must wait for its background tasks instead of leaving them a dangling pointer.
        auto* busy = new NumberTheoryEngine;
        busy->generatePrimesAsync(10000000);
        busy->computeLCMSumAsync(1000000000000LL);
        delete busy;
        QVERIFY(true);
    }
};

QTEST_GUILESS_MAIN(TestEngine)
#include "test_engine.moc"
