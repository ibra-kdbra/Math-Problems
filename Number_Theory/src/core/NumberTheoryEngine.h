#ifndef NUMBERTHEORYENGINE_H
#define NUMBERTHEORYENGINE_H

#include "AlgorithmResult.h"
#include <QObject>
#include <QHash>
#include <QList>
#include <QMutex>
#include <QThreadPool>
#include <QUrl>
#include <QVariantMap>
#include <functional>
#include <memory>
#include <utility>
#include <vector>

struct ExtendedGCDResult {
    long long gcd;
    long long x;
    long long y;
};

class NumberTheoryEngine : public QObject
{
    Q_OBJECT

public:
    explicit NumberTheoryEngine(QObject* parent = nullptr);
    // Waits for running computations: their tasks call back into this object.
    ~NumberTheoryEngine() override { m_pool.waitForDone(); }

    // Synchronous algorithm execution. Out-of-domain input gives ResultStatus::InvalidInput,
    // a result that does not exist or does not fit in 64 bits gives ResultStatus::Error.
    std::unique_ptr<AlgorithmResult> computeGCD(long long a, long long b);
    std::unique_ptr<AlgorithmResult> computeExtendedGCD(long long a, long long b);
    std::unique_ptr<AlgorithmResult> computeModularInverse(long long a, long long m);
    std::unique_ptr<AlgorithmResult> computeModularExponentiation(long long base, long long exponent, long long modulus);
    std::unique_ptr<AlgorithmResult> testPrimality(long long n);
    std::unique_ptr<AlgorithmResult> generatePrimes(long long limit);
    std::unique_ptr<AlgorithmResult> computeEulerTotient(long long n);
    // a(n) for a(i) = c1 a(i-1) + ... + ck a(i-k), with a(0..k-1) = initialTerms. Empty coefficients
    // mean Fibonacci (1, 1); empty initial terms mean 0, ..., 0, 1. modulus 0 computes the exact
    // value (an error if it does not fit in 64 bits); modulus m > 0 computes a(n) mod m.
    std::unique_ptr<AlgorithmResult> computeMatrixExponentiation(const std::vector<long long>& coefficients, long long n,
                                                                 const std::vector<long long>& initialTerms = {},
                                                                 long long modulus = 0);
    std::unique_ptr<AlgorithmResult> checkCubeFree(long long n);
    std::unique_ptr<AlgorithmResult> computeDivisorFunction(long long n);
    std::unique_ptr<AlgorithmResult> computeLCMSum(long long n);

    // Asynchronous execution for QML. The arguments are the text typed by the user and are parsed
    // here, so 64-bit values stay exact; empty or non-integer text gives an InvalidInput result.
    // Every call ends with computationFinished.
    Q_INVOKABLE void computeGCDAsync(const QString& a, const QString& b);
    Q_INVOKABLE void computeExtendedGCDAsync(const QString& a, const QString& b);
    Q_INVOKABLE void computeModularInverseAsync(const QString& a, const QString& m);
    Q_INVOKABLE void computeModularExponentiationAsync(const QString& base, const QString& exponent, const QString& modulus);
    Q_INVOKABLE void testPrimalityAsync(const QString& n);
    Q_INVOKABLE void generatePrimesAsync(const QString& limit);
    Q_INVOKABLE void computeEulerTotientAsync(const QString& n);
    // coefficients and initialTerms are lists such as "1, 1"; an empty modulus means exact values.
    Q_INVOKABLE void computeMatrixExponentiationAsync(const QString& coefficients, const QString& initialTerms,
                                                      const QString& n, const QString& modulus);
    Q_INVOKABLE void checkCubeFreeAsync(const QString& n);
    Q_INVOKABLE void computeDivisorFunctionAsync(const QString& n);
    Q_INVOKABLE void computeLCMSumAsync(const QString& n);

    // Writes a finished result (its "id" in computationFinished) to a file: JSON for .json, PDF for
    // .pdf, otherwise a Markdown report. Returns an empty string on success, else the error.
    Q_INVOKABLE QString exportResult(int resultId, const QUrl& file);

    // Parses a decimal 64-bit integer within [min, max].
    static bool validateInput(const QString& input, long long& output, long long min = LLONG_MIN, long long max = LLONG_MAX);

signals:
    // result: AlgorithmResult::toVariantMap() plus "id", the handle for exportResult().
    void computationFinished(const QVariantMap& result);

private:
    // Core algorithm implementations
    static unsigned long long gcdMagnitude(long long a, long long b);
    static long long gcd(long long a, long long b);
    static ExtendedGCDResult extendedGcd(long long a, long long b, AlgorithmResult* steps = nullptr);
    static long long modularExponentiation(long long base, long long exponent, long long modulus,
                                           AlgorithmResult* steps = nullptr);
    static long long smallestFactor(long long n);  // n itself when n is prime; n >= 2
    static std::vector<long long> sieveOfEratosthenes(long long limit, AlgorithmResult* steps = nullptr);
    static std::vector<std::pair<long long, int>> primeFactorization(long long n);
    static long long eulerTotient(long long n);
    static long long linearRecurrence(const std::vector<long long>& coefficients, const std::vector<long long>& initialTerms,
                                      long long n, long long modulus, AlgorithmResult* steps = nullptr);
    static long long cubeDivisor(long long n);  // smallest k > 1 with k^3 | n, or 0
    static long long divisorCount(const std::vector<std::pair<long long, int>>& factors);
    static long long lcmSum(long long n, AlgorithmResult* steps = nullptr);

    // Runs job on the pool and emits computationFinished with its result.
    void runAsync(AlgorithmType type, std::function<std::unique_ptr<AlgorithmResult>()> job);
    int storeResult(std::shared_ptr<const AlgorithmResult> result);

    // Runs the asynchronous computations; owned so that the destructor can wait for them.
    QThreadPool m_pool;

    // Finished results by id, for exportResult(); the oldest are dropped beyond MAX_STORED_RESULTS.
    QMutex m_resultsMutex;
    QHash<int, std::shared_ptr<const AlgorithmResult>> m_results;
    QList<int> m_resultOrder;
    int m_nextResultId = 1;

    // Constants
    static constexpr long long MAX_PRIME_LIMIT = 10000000; // 10 million
    static constexpr int MAX_RECURRENCE_ORDER = 10;
    static constexpr int MAX_STORED_RESULTS = 100;
    static constexpr int MAX_LISTED_DIVISORS = 1000;
};

#endif // NUMBERTHEORYENGINE_H
