#include "NumberTheoryEngine.h"

#include <QElapsedTimer>
#include <QFile>
#include <QFileInfo>
#include <QJsonArray>
#include <QMutexLocker>
#include <QPageSize>
#include <QPdfWriter>
#include <QRegularExpression>
#include <QSaveFile>
#include <QTextDocument>
#include <QtConcurrent/QtConcurrent>
#include <algorithm>
#include <climits>
#include <cmath>
#include <stdexcept>

namespace {

// 128-bit intermediates (a GCC/Clang extension) keep products of 64-bit values exact.
__extension__ typedef __int128 wide_int;
__extension__ typedef unsigned __int128 wide_uint;

const QString times = QStringLiteral(" × ");  // multiplication sign

unsigned long long magnitude(long long v)
{
    return v < 0 ? 0ULL - static_cast<unsigned long long>(v) : static_cast<unsigned long long>(v);
}

QString wideText(wide_int v)
{
    if (v == 0) return QStringLiteral("0");
    const bool negative = v < 0;
    wide_uint u = negative ? 0 - static_cast<wide_uint>(v) : static_cast<wide_uint>(v);
    QString digits;
    while (u > 0) {
        digits.prepend(QChar(static_cast<char>('0' + static_cast<int>(u % 10))));
        u /= 10;
    }
    return negative ? QStringLiteral("-") + digits : digits;
}

QString listText(const std::vector<long long>& values)
{
    QStringList parts;
    for (long long v : values) parts << QString::number(v);
    return parts.join(QStringLiteral(", "));
}

QString factorizationText(long long n, const std::vector<std::pair<long long, int>>& factors)
{
    if (factors.empty()) return QStringLiteral("%1 has no prime factors").arg(n);
    QStringList parts;
    for (const auto& [p, e] : factors) {
        parts << (e == 1 ? QString::number(p) : QStringLiteral("%1^%2").arg(p).arg(e));
    }
    return QStringLiteral("%1 = %2").arg(n).arg(parts.join(times));
}

QVariantList factorList(const std::vector<std::pair<long long, int>>& factors)
{
    QVariantList list;
    for (const auto& [p, e] : factors) list.append(QVariantMap{{"prime", p}, {"exponent", e}});
    return list;
}

// Runs body on a fresh result: invalid_argument (bad input) gives InvalidInput, every other
// exception gives Error, and the elapsed time is recorded either way.
template <typename Body>
std::unique_ptr<AlgorithmResult> runAlgorithm(AlgorithmType type, const QJsonObject& inputs, Body&& body)
{
    auto result = std::make_unique<AlgorithmResult>(type);
    result->setInputParameters(inputs);

    QElapsedTimer timer;
    timer.start();
    try {
        body(*result);
    } catch (const std::invalid_argument& e) {
        result->setErrorMessage(QString::fromUtf8(e.what()));
        result->setStatus(ResultStatus::InvalidInput);
    } catch (const std::exception& e) {
        result->setErrorMessage(QString::fromUtf8(e.what()));
    }
    result->setExecutionTime(timer.elapsed());
    return result;
}

std::unique_ptr<AlgorithmResult> invalidInput(AlgorithmType type, const QJsonObject& inputs, const QString& message)
{
    auto result = std::make_unique<AlgorithmResult>(type);
    result->setInputParameters(inputs);
    result->setErrorMessage(message);
    result->setStatus(ResultStatus::InvalidInput);
    return result;
}

std::invalid_argument invalid(const QString& message)
{
    return std::invalid_argument(message.toStdString());
}

// Parses the text of one input field; on failure error explains what is wrong with it.
bool parseInteger(const QString& name, const QString& text, long long& value, QString& error)
{
    const QString trimmed = text.trimmed();
    if (trimmed.isEmpty()) {
        error = QStringLiteral("Enter a value for %1.").arg(name);
        return false;
    }
    if (NumberTheoryEngine::validateInput(trimmed, value)) return true;
    static const QRegularExpression digits(QStringLiteral("^[+-]?[0-9]+$"));
    error = digits.match(trimmed).hasMatch()
        ? QStringLiteral("%1 = %2 is outside the signed 64-bit range.").arg(name, trimmed)
        : QStringLiteral("%1: \"%2\" is not an integer.").arg(name, trimmed);
    return false;
}

// Parses a list such as "1, 1" or "2 3".
bool parseIntegerList(const QString& name, const QString& text, std::vector<long long>& values, QString& error)
{
    values.clear();
    static const QRegularExpression separators(QStringLiteral("[,;\\s]+"));
    const QStringList parts = text.split(separators, Qt::SkipEmptyParts);
    if (parts.isEmpty()) {
        error = QStringLiteral("Enter at least one value for %1.").arg(name);
        return false;
    }
    for (const QString& part : parts) {
        long long v;
        if (!parseInteger(name, part, v, error)) return false;
        values.push_back(v);
    }
    return true;
}

// floor(sqrt(n)) for n >= 0
long long isqrt(long long n)
{
    long long r = static_cast<long long>(std::sqrt(static_cast<long double>(n)));
    while (r > 0 && r > n / r) --r;
    while ((r + 1) <= n / (r + 1)) ++r;
    return r;
}

}  // namespace

NumberTheoryEngine::NumberTheoryEngine(QObject* parent)
    : QObject(parent)
{
}

// ---------------------------------------------------------------------------------------------
// Synchronous algorithms

std::unique_ptr<AlgorithmResult> NumberTheoryEngine::computeGCD(long long a, long long b)
{
    return runAlgorithm(AlgorithmType::GCD, {{"a", a}, {"b", b}}, [&](AlgorithmResult& r) {
        unsigned long long x = magnitude(a);
        unsigned long long y = magnitude(b);
        if (a < 0 || b < 0) {
            r.addExecutionStep("Signs do not change the divisors",
                               QStringLiteral("gcd(%1, %2) = gcd(%3, %4)").arg(a).arg(b).arg(x).arg(y));
        }
        if (x < y) std::swap(x, y);

        // Euclid: gcd(x, y) = gcd(y, x mod y)
        while (y != 0) {
            const unsigned long long q = x / y;
            const unsigned long long rem = x % y;
            r.addExecutionStep(QStringLiteral("Divide %1 by %2").arg(x).arg(y),
                               QStringLiteral("%1 = %2%3%4 + %5").arg(x).arg(q).arg(times).arg(y).arg(rem));
            x = y;
            y = rem;
        }
        r.addExecutionStep("The remainder is 0: the last divisor is the GCD",
                           QStringLiteral("gcd(%1, %2) = %3").arg(a).arg(b).arg(x));
        if (x > static_cast<unsigned long long>(LLONG_MAX)) {
            throw std::overflow_error("gcd = 2^63 does not fit in a signed 64-bit integer");
        }
        r.setMainResult(static_cast<long long>(x));
    });
}

std::unique_ptr<AlgorithmResult> NumberTheoryEngine::computeExtendedGCD(long long a, long long b)
{
    return runAlgorithm(AlgorithmType::ExtendedGCD, {{"a", a}, {"b", b}}, [&](AlgorithmResult& r) {
        const ExtendedGCDResult e = extendedGcd(a, b, &r);
        r.addExecutionStep(QString::fromUtf8("Bézout's identity"),
                           QStringLiteral("%1·(%2) + %3·(%4) = %5").arg(a).arg(e.x).arg(b).arg(e.y).arg(e.gcd));
        r.setMainResult(QVariantMap{{"gcd", e.gcd}, {"x", e.x}, {"y", e.y}});
    });
}

std::unique_ptr<AlgorithmResult> NumberTheoryEngine::computeModularInverse(long long a, long long m)
{
    return runAlgorithm(AlgorithmType::ModularInverse, {{"a", a}, {"m", m}}, [&](AlgorithmResult& r) {
        if (m <= 0) throw invalid(QStringLiteral("The modulus m must be positive."));

        long long reduced = a % m;
        if (reduced < 0) reduced += m;
        if (reduced != a) {
            r.addExecutionStep("Reduce a modulo m", QStringLiteral("%1 mod %2 = %3").arg(a).arg(m).arg(reduced));
        }

        const ExtendedGCDResult e = extendedGcd(reduced, m, &r);
        if (e.gcd != 1) {
            throw std::domain_error(QStringLiteral("gcd(%1, %2) = %3, so %1 has no inverse modulo %2.")
                                        .arg(a).arg(m).arg(e.gcd).toStdString());
        }
        long long x = e.x % m;
        if (x < 0) x += m;
        r.addExecutionStep(QStringLiteral("The coefficient of a, reduced into [0, m), is the inverse"),
                           QStringLiteral("%1·%2 ≡ 1 (mod %3)").arg(a).arg(x).arg(m));
        r.setMainResult(x);
    });
}

std::unique_ptr<AlgorithmResult> NumberTheoryEngine::computeModularExponentiation(long long base, long long exponent, long long modulus)
{
    const QJsonObject inputs{{"base", base}, {"exponent", exponent}, {"modulus", modulus}};
    return runAlgorithm(AlgorithmType::ModularExponentiation, inputs, [&](AlgorithmResult& r) {
        r.setMainResult(modularExponentiation(base, exponent, modulus, &r));
    });
}

std::unique_ptr<AlgorithmResult> NumberTheoryEngine::testPrimality(long long n)
{
    return runAlgorithm(AlgorithmType::PrimalityTest, {{"n", n}}, [&](AlgorithmResult& r) {
        if (n < 2) {
            r.addExecutionStep("Numbers below 2 are not prime", QStringLiteral("%1 < 2").arg(n));
            r.setDetails({{"smallestFactor", 0}, {"sqrtBound", 0}});
            r.setMainResult(false);
            return;
        }
        const long long bound = isqrt(n);
        const long long p = smallestFactor(n);
        r.addExecutionStep(QStringLiteral("Trial division by 2, 3 and 6k ± 1 up to √n ≈ %1").arg(bound),
                           p == n ? QStringLiteral("no divisor found: %1 is prime").arg(n)
                                  : QStringLiteral("%1 = %2%3%4").arg(n).arg(p).arg(times).arg(n / p));
        r.setDetails({{"smallestFactor", p}, {"sqrtBound", bound}});
        r.setMainResult(p == n);
    });
}

std::unique_ptr<AlgorithmResult> NumberTheoryEngine::generatePrimes(long long limit)
{
    return runAlgorithm(AlgorithmType::PrimeSieve, {{"limit", limit}}, [&](AlgorithmResult& r) {
        const auto primes = sieveOfEratosthenes(limit, &r);
        r.addExecutionStep("The numbers left are the primes",
                           QStringLiteral("π(%1) = %2").arg(limit).arg(primes.size()));

        QVariantList primeList;
        primeList.reserve(static_cast<qsizetype>(primes.size()));
        for (auto prime : primes) {
            primeList.append(prime);
        }
        r.setMainResult(primeList);
    });
}

std::unique_ptr<AlgorithmResult> NumberTheoryEngine::computeEulerTotient(long long n)
{
    return runAlgorithm(AlgorithmType::EulerTotient, {{"n", n}}, [&](AlgorithmResult& r) {
        if (n < 1) throw invalid(QStringLiteral("φ(n) is defined for n ≥ 1."));
        const auto factors = primeFactorization(n);
        r.addExecutionStep("Factorise n", factorizationText(n, factors));

        long long phi = n;
        QString formula = QString::number(n);
        for (const auto& [p, e] : factors) {
            phi -= phi / p;
            formula += QStringLiteral("%1(1 − 1/%2)").arg(times).arg(p);
        }
        r.addExecutionStep(QStringLiteral("φ(n) = n ∏ (1 − 1/p) over the primes p dividing n"),
                           QStringLiteral("φ(%1) = %2 = %3").arg(n).arg(formula).arg(phi));
        r.setDetails({{"primeFactors", factorList(factors)}});
        r.setMainResult(phi);
    });
}

std::unique_ptr<AlgorithmResult> NumberTheoryEngine::computeMatrixExponentiation(const std::vector<long long>& coefficients,
                                                                                 long long n,
                                                                                 const std::vector<long long>& initialTerms,
                                                                                 long long modulus)
{
    const std::vector<long long> c = coefficients.empty() ? std::vector<long long>{1, 1} : coefficients;
    std::vector<long long> init = initialTerms;
    if (init.empty()) {
        init.assign(c.size(), 0);
        init.back() = 1;
    }
    const QJsonObject inputs{{"n", n}, {"coefficients", listText(c)}, {"initialTerms", listText(init)}, {"modulus", modulus}};

    return runAlgorithm(AlgorithmType::MatrixExponentiation, inputs, [&](AlgorithmResult& r) {
        if (static_cast<int>(c.size()) > MAX_RECURRENCE_ORDER) {
            throw invalid(QStringLiteral("At most %1 coefficients are supported.").arg(MAX_RECURRENCE_ORDER));
        }
        if (init.size() != c.size()) {
            throw invalid(QStringLiteral("Give exactly %1 initial terms a(0) … a(%2), one per coefficient.")
                              .arg(c.size()).arg(c.size() - 1));
        }
        if (n < 0) throw invalid(QStringLiteral("n must be non-negative."));
        if (modulus < 0) throw invalid(QStringLiteral("The modulus must be positive (or empty for exact values)."));

        const long long value = linearRecurrence(c, init, n, modulus, &r);

        const int k = static_cast<int>(c.size());
        QVariantList matrix;
        for (int row = 0; row < k; ++row) {
            QVariantList entries;
            for (int col = 0; col < k; ++col) {
                entries.append(row < k - 1 ? (col == row + 1 ? 1LL : 0LL) : c[k - 1 - col]);
            }
            matrix.append(QVariant(entries));
        }
        QVariantList cList, initList;
        for (long long v : c) cList.append(v);
        for (long long v : init) initList.append(v);
        r.setDetails({{"matrix", matrix}, {"coefficients", cList}, {"initialTerms", initList}, {"modulus", modulus}});
        r.setMainResult(value);
    });
}

std::unique_ptr<AlgorithmResult> NumberTheoryEngine::checkCubeFree(long long n)
{
    return runAlgorithm(AlgorithmType::CubeFreeCheck, {{"n", n}}, [&](AlgorithmResult& r) {
        if (n < 1) throw invalid(QStringLiteral("Cube-freeness is defined for n ≥ 1."));
        const long long k = cubeDivisor(n);
        r.addExecutionStep(QStringLiteral("Test whether k³ divides n for k = 2, 3, … while k³ ≤ n"),
                           k ? QStringLiteral("k = %1: k³ = %2 divides %3 (%3 = %2%4%5)").arg(k).arg(k * k * k).arg(n).arg(times).arg(n / (k * k * k))
                             : QStringLiteral("no cube k³ > 1 divides %1").arg(n));
        r.setDetails({{"cubeDivisor", k}});
        r.setMainResult(k == 0);
    });
}

std::unique_ptr<AlgorithmResult> NumberTheoryEngine::computeDivisorFunction(long long n)
{
    return runAlgorithm(AlgorithmType::DivisorFunction, {{"n", n}}, [&](AlgorithmResult& r) {
        if (n < 1) throw invalid(QStringLiteral("d(n) is defined for n ≥ 1."));
        const auto factors = primeFactorization(n);
        r.addExecutionStep("Factorise n", factorizationText(n, factors));

        const long long count = divisorCount(factors);
        QStringList terms;
        for (const auto& [p, e] : factors) terms << QStringLiteral("(%1 + 1)").arg(e);
        r.addExecutionStep("Each divisor picks an exponent 0 … e for every prime power p^e",
                           QStringLiteral("d(%1) = %2 = %3").arg(n).arg(terms.isEmpty() ? QStringLiteral("1") : terms.join(QString())).arg(count));

        // List the divisors: every product of the prime powers, sorted.
        std::vector<long long> divisors{1};
        for (const auto& [p, e] : factors) {
            const size_t existing = divisors.size();
            long long power = 1;
            for (int i = 1; i <= e; ++i) {
                power *= p;
                for (size_t j = 0; j < existing; ++j) divisors.push_back(divisors[j] * power);
            }
        }
        std::sort(divisors.begin(), divisors.end());

        QVariantList listed;
        QStringList shown;
        for (size_t i = 0; i < divisors.size() && i < static_cast<size_t>(MAX_LISTED_DIVISORS); ++i) {
            listed.append(divisors[i]);
            if (i < 60) shown << QString::number(divisors[i]);
        }
        r.addExecutionStep("The divisors", shown.join(QStringLiteral(", ")) + (divisors.size() > 60 ? QStringLiteral(", …") : QString()));
        r.setDetails({{"divisors", listed},
                      {"divisorsTruncated", divisors.size() > static_cast<size_t>(MAX_LISTED_DIVISORS)},
                      {"primeFactors", factorList(factors)}});
        r.setMainResult(count);
    });
}

std::unique_ptr<AlgorithmResult> NumberTheoryEngine::computeLCMSum(long long n)
{
    return runAlgorithm(AlgorithmType::LCMSum, {{"n", n}}, [&](AlgorithmResult& r) {
        if (n < 1) throw invalid(QStringLiteral("The LCM sum is defined for n ≥ 1."));
        r.setMainResult(lcmSum(n, &r));
    });
}

// ---------------------------------------------------------------------------------------------
// Core algorithms

unsigned long long NumberTheoryEngine::gcdMagnitude(long long a, long long b)
{
    unsigned long long x = magnitude(a);
    unsigned long long y = magnitude(b);
    while (y != 0) {
        const unsigned long long t = x % y;
        x = y;
        y = t;
    }
    return x;
}

long long NumberTheoryEngine::gcd(long long a, long long b)
{
    const unsigned long long g = gcdMagnitude(a, b);
    if (g > static_cast<unsigned long long>(LLONG_MAX)) {
        throw std::overflow_error("gcd = 2^63 does not fit in a signed 64-bit integer");
    }
    return static_cast<long long>(g);
}

ExtendedGCDResult NumberTheoryEngine::extendedGcd(long long a, long long b, AlgorithmResult* steps)
{
    // Iterative extended Euclid in 128 bits: every remainder r satisfies r = a*s + b*t.
    wide_int oldR = a, r = b, oldS = 1, s = 0, oldT = 0, t = 1;
    while (r != 0) {
        const wide_int q = oldR / r;
        const wide_int rem = oldR - q * r;
        const wide_int nextS = oldS - q * s;
        const wide_int nextT = oldT - q * t;
        if (steps) {
            steps->addExecutionStep(QStringLiteral("Divide %1 by %2").arg(wideText(oldR), wideText(r)),
                                    QStringLiteral("%1 = %2%3%4 + %5;   %5 = %6·(%7) + %8·(%9)")
                                        .arg(wideText(oldR), wideText(q), times, wideText(r), wideText(rem))
                                        .arg(a).arg(wideText(nextS)).arg(b).arg(wideText(nextT)));
        }
        oldR = r;
        r = rem;
        oldS = s;
        s = nextS;
        oldT = t;
        t = nextT;
    }
    if (oldR < 0) {  // make the gcd non-negative; the identity still holds with both signs flipped
        oldR = -oldR;
        oldS = -oldS;
        oldT = -oldT;
    }
    if (oldR > LLONG_MAX || oldS > LLONG_MAX || oldS < LLONG_MIN || oldT > LLONG_MAX || oldT < LLONG_MIN) {
        throw std::overflow_error("the result does not fit in signed 64-bit integers");
    }
    return {static_cast<long long>(oldR), static_cast<long long>(oldS), static_cast<long long>(oldT)};
}

long long NumberTheoryEngine::modularExponentiation(long long base, long long exponent, long long modulus,
                                                    AlgorithmResult* steps)
{
    if (modulus <= 0) {
        throw invalid(QStringLiteral("The modulus must be positive."));
    }
    if (exponent < 0) {
        throw invalid(QStringLiteral("The exponent must be non-negative."));
    }

    // Square-and-multiply. Products are formed in 128 bits so that moduli up to 2^63 - 1 do not
    // overflow, and the base is reduced into [0, modulus) so negative bases work.
    long long reduced = base % modulus;
    if (reduced < 0) reduced += modulus;
    if (steps && reduced != base) {
        steps->addExecutionStep("Reduce the base modulo m", QStringLiteral("%1 mod %2 = %3").arg(base).arg(modulus).arg(reduced));
    }
    wide_int result = 1 % modulus;
    wide_int b = reduced;
    if (steps && exponent == 0) {
        steps->addExecutionStep("Exponent 0: the empty product", QStringLiteral("result = 1 mod %1 = %2").arg(modulus).arg(wideText(result)));
    }

    for (int bit = 0; exponent > 0; ++bit) {
        const bool set = exponent & 1;
        if (set) {
            result = (result * b) % modulus;
        }
        if (steps) {
            steps->addExecutionStep(QStringLiteral("Bit %1 of the exponent is %2").arg(bit).arg(set ? 1 : 0),
                                    QStringLiteral("%1^(2^%2) mod %3 = %4;  result = %5%6")
                                        .arg(reduced).arg(bit).arg(modulus).arg(wideText(b), wideText(result),
                                                                                set ? QString() : QStringLiteral(" (unchanged)")));
        }
        exponent >>= 1;
        if (exponent > 0) {
            b = (b * b) % modulus;
        }
    }

    return static_cast<long long>(result);
}

long long NumberTheoryEngine::smallestFactor(long long n)
{
    if (n % 2 == 0) return 2;
    if (n % 3 == 0) return 3;
    for (long long i = 5; i <= n / i; i += 6) {
        if (n % i == 0) return i;
        if (n % (i + 2) == 0) return i + 2;
    }
    return n;
}

std::vector<long long> NumberTheoryEngine::sieveOfEratosthenes(long long limit, AlgorithmResult* steps)
{
    if (limit > MAX_PRIME_LIMIT) {
        throw invalid(QStringLiteral("The limit must be at most %1.").arg(MAX_PRIME_LIMIT));
    }
    std::vector<long long> primes;
    if (limit < 2) {
        return primes;  // no primes below 2 (also covers negative limits)
    }

    std::vector<bool> isPrime(static_cast<size_t>(limit) + 1, true);
    isPrime[0] = isPrime[1] = false;

    for (long long i = 2; i <= limit; ++i) {
        if (isPrime[i]) {
            primes.push_back(i);
            if (i <= limit / i) {
                if (steps) {
                    steps->addExecutionStep(QStringLiteral("%1 is prime: cross out its multiples").arg(i),
                                            QStringLiteral("%1, %2, %3, … (starting at p²)")
                                                .arg(i * i).arg(i * i + i).arg(i * i + 2 * i));
                }
                for (long long j = i * i; j <= limit; j += i) {  // smaller multiples are already crossed out
                    isPrime[j] = false;
                }
            }
        }
    }

    return primes;
}

std::vector<std::pair<long long, int>> NumberTheoryEngine::primeFactorization(long long n)
{
    std::vector<std::pair<long long, int>> factors;
    if (n < 2) {
        return factors;  // 1 (and anything below) has no prime factors
    }

    for (long long p = 2; p <= n / p; p += (p == 2 ? 1 : 2)) {
        int count = 0;
        while (n % p == 0) {
            ++count;
            n /= p;
        }
        if (count > 0) {
            factors.emplace_back(p, count);
        }
    }
    if (n > 1) {
        factors.emplace_back(n, 1);  // the remaining cofactor is prime
    }
    return factors;
}

long long NumberTheoryEngine::eulerTotient(long long n)
{
    long long result = n;
    for (const auto& [p, e] : primeFactorization(n)) {
        result -= result / p;
    }
    return result;
}

long long NumberTheoryEngine::linearRecurrence(const std::vector<long long>& coefficients,
                                               const std::vector<long long>& initialTerms, long long n,
                                               long long modulus, AlgorithmResult* steps)
{
    const int k = static_cast<int>(coefficients.size());
    using Matrix = std::vector<std::vector<wide_int>>;

    auto reduce = [modulus](wide_int v) -> wide_int {
        if (modulus == 0) return v;
        v %= modulus;
        return v < 0 ? v + modulus : v;
    };
    // Exact mode checks every operation: 128-bit overflow means the terms grow too fast.
    auto mulAdd = [&](wide_int acc, wide_int x, wide_int y) -> wide_int {
        if (modulus != 0) return (acc + x * y % modulus) % modulus;
        wide_int product;
        if (__builtin_mul_overflow(x, y, &product) || __builtin_add_overflow(acc, product, &acc)) {
            throw std::overflow_error("the terms grow beyond 128 bits; enter a modulus");
        }
        return acc;
    };
    auto multiply = [&](const Matrix& A, const Matrix& B) {
        Matrix C(k, std::vector<wide_int>(k, 0));
        for (int i = 0; i < k; ++i)
            for (int x = 0; x < k; ++x)
                if (A[i][x] != 0)
                    for (int j = 0; j < k; ++j) C[i][j] = mulAdd(C[i][j], A[i][x], B[x][j]);
        return C;
    };
    auto fit = [](wide_int v) -> long long {
        if (v > LLONG_MAX || v < LLONG_MIN) {
            throw std::overflow_error("a(n) does not fit in a signed 64-bit integer; enter a modulus");
        }
        return static_cast<long long>(v);
    };

    QStringList recurrence;
    for (int i = 0; i < k; ++i) recurrence << QStringLiteral("%1·a(n−%2)").arg(coefficients[i]).arg(i + 1);
    if (steps) {
        steps->addExecutionStep("The recurrence", QStringLiteral("a(n) = %1%2").arg(recurrence.join(QStringLiteral(" + ")),
                                                                                   modulus ? QStringLiteral("  (mod %1)").arg(modulus) : QString()));
    }

    if (n < k) {
        const long long value = fit(reduce(initialTerms[n]));
        if (steps) steps->addExecutionStep("n < k: a(n) is one of the initial terms", QStringLiteral("a(%1) = %2").arg(n).arg(value));
        return value;
    }

    // Companion matrix: maps (a(i-k+1), ..., a(i)) to (a(i-k+2), ..., a(i+1)).
    Matrix T(k, std::vector<wide_int>(k, 0));
    for (int row = 0; row < k - 1; ++row) T[row][row + 1] = 1;
    for (int col = 0; col < k; ++col) T[k - 1][col] = reduce(coefficients[k - 1 - col]);

    QStringList rows;
    for (const auto& row : T) {
        QStringList entries;
        for (wide_int v : row) entries << wideText(v);
        rows << QStringLiteral("[%1]").arg(entries.join(QStringLiteral(", ")));
    }
    const long long power = n - k + 1;
    if (steps) {
        steps->addExecutionStep("Companion matrix T", rows.join(QStringLiteral("  ")));
        steps->addExecutionStep(QStringLiteral("(a(n−k+1), …, a(n)) = T^%1 (a(0), …, a(k−1))").arg(power),
                                QStringLiteral("T^%1 by repeated squaring: %2 squarings, %3 multiplications")
                                    .arg(power).arg(static_cast<int>(std::floor(std::log2(static_cast<double>(power)))))
                                    .arg(std::max(0, __builtin_popcountll(static_cast<unsigned long long>(power)) - 1)));
    }

    Matrix result(k, std::vector<wide_int>(k, 0));
    for (int i = 0; i < k; ++i) result[i][i] = 1;
    Matrix base = T;
    for (long long e = power; e > 0; e >>= 1) {
        if (e & 1) result = multiply(result, base);
        if (e > 1) base = multiply(base, base);
    }

    wide_int value = 0;
    for (int j = 0; j < k; ++j) value = mulAdd(value, result[k - 1][j], reduce(initialTerms[j]));
    const long long term = fit(value);
    if (steps) {
        steps->addExecutionStep("a(n) is the last entry of that vector", QStringLiteral("a(%1) = %2").arg(n).arg(term));
    }
    return term;
}

long long NumberTheoryEngine::cubeDivisor(long long n)
{
    // The smallest such k is prime (a prime factor of a composite k would be a smaller one).
    for (long long k = 2; k <= n / k / k; ++k) {
        if (n % (k * k * k) == 0) return k;
    }
    return 0;
}

long long NumberTheoryEngine::divisorCount(const std::vector<std::pair<long long, int>>& factors)
{
    long long count = 1;
    for (const auto& [p, e] : factors) count *= (e + 1);
    return count;
}

long long NumberTheoryEngine::lcmSum(long long n, AlgorithmResult* steps)
{
    // sum_{i=1}^{n} lcm(i, n) = n/2 * (1 + sum_{d | n} d * phi(d)), computed in O(sqrt n) with
    // 128-bit intermediates. (Grouping i by g = gcd(i, n) turns lcm(i, n) = i n / g into sums of
    // integers coprime to n / g, whose totals are expressed through Euler's phi.)
    if (n < 1) {
        throw invalid(QStringLiteral("n must be positive."));
    }
    // The sum includes lcm(n, n) + lcm(n - 1, n) = n^2, so it cannot fit once n^2 does not.
    if (n > 3037000499LL) {
        throw std::overflow_error("the LCM sum exceeds n^2, which does not fit in a 64-bit integer");
    }
    std::vector<long long> divisors;
    for (long long d = 1; d <= n / d; ++d) {
        if (n % d == 0) {
            divisors.push_back(d);
            if (n / d != d) divisors.push_back(n / d);
        }
    }
    std::sort(divisors.begin(), divisors.end());

    if (steps) {
        steps->addExecutionStep("Group i by g = gcd(i, n): lcm(i, n) = i·n/g",
                                QStringLiteral("Σ lcm(i, n) = n/2 · (1 + Σ_{d|n} d·φ(d))"));
    }
    wide_int divisorSum = 0;
    for (long long d : divisors) {
        const long long phi = eulerTotient(d);
        divisorSum += static_cast<wide_int>(d) * phi;
        if (steps) {
            steps->addExecutionStep(QStringLiteral("Divisor d = %1").arg(d),
                                    QStringLiteral("d·φ(d) = %1%2%3 = %4").arg(d).arg(times).arg(phi).arg(wideText(static_cast<wide_int>(d) * phi)));
        }
    }
    wide_int product;
    if (__builtin_mul_overflow(divisorSum + 1, static_cast<wide_int>(n), &product) || product / 2 > LLONG_MAX) {
        throw std::overflow_error("the LCM sum does not fit in a 64-bit integer");
    }
    const long long total = static_cast<long long>(product / 2);
    if (steps) {
        steps->addExecutionStep(QStringLiteral("Σ_{d|n} d·φ(d) = %1").arg(wideText(divisorSum)),
                                QStringLiteral("%1/2 · (1 + %2) = %3").arg(n).arg(wideText(divisorSum)).arg(total));
    }
    return total;
}

// ---------------------------------------------------------------------------------------------
// Asynchronous entry points for QML

void NumberTheoryEngine::runAsync(AlgorithmType type, std::function<std::unique_ptr<AlgorithmResult>()> job)
{
    (void)QtConcurrent::run(&m_pool, [this, type, job = std::move(job)]() {
        std::unique_ptr<AlgorithmResult> result;
        try {
            result = job();
        } catch (const std::exception& e) {
            result = std::make_unique<AlgorithmResult>(type);
            result->setErrorMessage(QString::fromUtf8(e.what()));
        }
        std::shared_ptr<const AlgorithmResult> shared(std::move(result));
        QVariantMap map = shared->toVariantMap();
        map["id"] = storeResult(shared);
        emit computationFinished(map);
    });
}

int NumberTheoryEngine::storeResult(std::shared_ptr<const AlgorithmResult> result)
{
    QMutexLocker lock(&m_resultsMutex);
    const int id = m_nextResultId++;
    m_results.insert(id, std::move(result));
    m_resultOrder.append(id);
    while (m_resultOrder.size() > MAX_STORED_RESULTS) {
        m_results.remove(m_resultOrder.takeFirst());
    }
    return id;
}

void NumberTheoryEngine::computeGCDAsync(const QString& a, const QString& b)
{
    runAsync(AlgorithmType::GCD, [this, a, b]() {
        long long x, y;
        QString error;
        if (!parseInteger("a", a, x, error) || !parseInteger("b", b, y, error))
            return invalidInput(AlgorithmType::GCD, {{"a", a}, {"b", b}}, error);
        return computeGCD(x, y);
    });
}

void NumberTheoryEngine::computeExtendedGCDAsync(const QString& a, const QString& b)
{
    runAsync(AlgorithmType::ExtendedGCD, [this, a, b]() {
        long long x, y;
        QString error;
        if (!parseInteger("a", a, x, error) || !parseInteger("b", b, y, error))
            return invalidInput(AlgorithmType::ExtendedGCD, {{"a", a}, {"b", b}}, error);
        return computeExtendedGCD(x, y);
    });
}

void NumberTheoryEngine::computeModularInverseAsync(const QString& a, const QString& m)
{
    runAsync(AlgorithmType::ModularInverse, [this, a, m]() {
        long long x, mod;
        QString error;
        if (!parseInteger("a", a, x, error) || !parseInteger("m", m, mod, error))
            return invalidInput(AlgorithmType::ModularInverse, {{"a", a}, {"m", m}}, error);
        return computeModularInverse(x, mod);
    });
}

void NumberTheoryEngine::computeModularExponentiationAsync(const QString& base, const QString& exponent, const QString& modulus)
{
    runAsync(AlgorithmType::ModularExponentiation, [this, base, exponent, modulus]() {
        long long b, e, m;
        QString error;
        if (!parseInteger("base", base, b, error) || !parseInteger("exponent", exponent, e, error) ||
            !parseInteger("modulus", modulus, m, error))
            return invalidInput(AlgorithmType::ModularExponentiation,
                                {{"base", base}, {"exponent", exponent}, {"modulus", modulus}}, error);
        return computeModularExponentiation(b, e, m);
    });
}

void NumberTheoryEngine::testPrimalityAsync(const QString& n)
{
    runAsync(AlgorithmType::PrimalityTest, [this, n]() {
        long long v;
        QString error;
        if (!parseInteger("n", n, v, error)) return invalidInput(AlgorithmType::PrimalityTest, {{"n", n}}, error);
        return testPrimality(v);
    });
}

void NumberTheoryEngine::generatePrimesAsync(const QString& limit)
{
    runAsync(AlgorithmType::PrimeSieve, [this, limit]() {
        long long v;
        QString error;
        if (!parseInteger("limit", limit, v, error)) return invalidInput(AlgorithmType::PrimeSieve, {{"limit", limit}}, error);
        return generatePrimes(v);
    });
}

void NumberTheoryEngine::computeEulerTotientAsync(const QString& n)
{
    runAsync(AlgorithmType::EulerTotient, [this, n]() {
        long long v;
        QString error;
        if (!parseInteger("n", n, v, error)) return invalidInput(AlgorithmType::EulerTotient, {{"n", n}}, error);
        return computeEulerTotient(v);
    });
}

void NumberTheoryEngine::computeMatrixExponentiationAsync(const QString& coefficients, const QString& initialTerms,
                                                          const QString& n, const QString& modulus)
{
    runAsync(AlgorithmType::MatrixExponentiation, [this, coefficients, initialTerms, n, modulus]() {
        std::vector<long long> c, init;
        long long term, m = 0;
        QString error;
        const bool ok = parseIntegerList("the coefficients", coefficients, c, error) &&
                        parseIntegerList("the initial terms", initialTerms, init, error) &&
                        parseInteger("n", n, term, error) &&
                        (modulus.trimmed().isEmpty() || parseInteger("the modulus", modulus, m, error));
        if (!ok) {
            return invalidInput(AlgorithmType::MatrixExponentiation,
                                {{"coefficients", coefficients}, {"initialTerms", initialTerms}, {"n", n}, {"modulus", modulus}},
                                error);
        }
        if (m == 0 && !modulus.trimmed().isEmpty()) {
            return invalidInput(AlgorithmType::MatrixExponentiation,
                                {{"coefficients", coefficients}, {"initialTerms", initialTerms}, {"n", n}, {"modulus", modulus}},
                                QStringLiteral("The modulus must be positive; leave it empty for exact values."));
        }
        return computeMatrixExponentiation(c, term, init, m);
    });
}

void NumberTheoryEngine::checkCubeFreeAsync(const QString& n)
{
    runAsync(AlgorithmType::CubeFreeCheck, [this, n]() {
        long long v;
        QString error;
        if (!parseInteger("n", n, v, error)) return invalidInput(AlgorithmType::CubeFreeCheck, {{"n", n}}, error);
        return checkCubeFree(v);
    });
}

void NumberTheoryEngine::computeDivisorFunctionAsync(const QString& n)
{
    runAsync(AlgorithmType::DivisorFunction, [this, n]() {
        long long v;
        QString error;
        if (!parseInteger("n", n, v, error)) return invalidInput(AlgorithmType::DivisorFunction, {{"n", n}}, error);
        return computeDivisorFunction(v);
    });
}

void NumberTheoryEngine::computeLCMSumAsync(const QString& n)
{
    runAsync(AlgorithmType::LCMSum, [this, n]() {
        long long v;
        QString error;
        if (!parseInteger("n", n, v, error)) return invalidInput(AlgorithmType::LCMSum, {{"n", n}}, error);
        return computeLCMSum(v);
    });
}

// ---------------------------------------------------------------------------------------------
// Utilities

bool NumberTheoryEngine::validateInput(const QString& input, long long& output, long long min, long long max)
{
    bool ok = false;
    output = input.trimmed().toLongLong(&ok, 10);
    return ok && output >= min && output <= max;
}

QString NumberTheoryEngine::exportResult(int resultId, const QUrl& file)
{
    std::shared_ptr<const AlgorithmResult> result;
    {
        QMutexLocker lock(&m_resultsMutex);
        result = m_results.value(resultId);
    }
    if (!result) {
        return tr("This result is no longer available; compute it again.");
    }

    const QString path = file.isLocalFile() ? file.toLocalFile() : file.toString();
    if (path.isEmpty()) {
        return tr("No file name given.");
    }
    const QString suffix = QFileInfo(path).suffix().toLower();

    if (suffix == "pdf") {
        QFile probe(path);  // QPdfWriter does not report errors: check that the file can be written
        if (!probe.open(QIODevice::WriteOnly)) {
            return tr("Cannot write %1: %2").arg(path, probe.errorString());
        }
        probe.close();
        QPdfWriter writer(path);
        writer.setPageSize(QPageSize(QPageSize::A4));
        writer.setTitle(result->getAlgorithmName());
        writer.setCreator("Number Theory Explorer");
        QTextDocument document;
        document.setMarkdown(result->toFormattedString());
        document.print(&writer);
        return {};
    }

    QSaveFile out(path);
    if (!out.open(QIODevice::WriteOnly)) {
        return tr("Cannot write %1: %2").arg(path, out.errorString());
    }
    out.write(suffix == "json" ? QJsonDocument(result->toJson()).toJson(QJsonDocument::Indented)
                               : result->toFormattedString().toUtf8());
    if (!out.commit()) {
        return tr("Cannot write %1: %2").arg(path, out.errorString());
    }
    return {};
}
