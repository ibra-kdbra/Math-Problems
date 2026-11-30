#include "AlgorithmResult.h"
#include <QJsonArray>
#include <QMetaType>

AlgorithmResult::AlgorithmResult(AlgorithmType type)
    : m_algorithmType(type)
    , m_status(ResultStatus::Success)
    , m_executionTime(0)
    , m_startTime(QDateTime::currentDateTime())
{
}

void AlgorithmResult::setStatus(ResultStatus status)
{
    m_status = status;
}

void AlgorithmResult::setMainResult(const QVariant& result)
{
    m_mainResult = result;
}

void AlgorithmResult::setErrorMessage(const QString& message)
{
    m_errorMessage = message;
    if (!message.isEmpty()) {
        m_status = ResultStatus::Error;
    }
}

void AlgorithmResult::setExecutionTime(qint64 milliseconds)
{
    m_executionTime = milliseconds;
}

void AlgorithmResult::addExecutionStep(const QString& description, const QString& result)
{
    if (m_executionSteps.size() >= MaxExecutionSteps) {
        if (!m_stepsTruncated) {
            m_stepsTruncated = true;
            m_executionSteps.append({QStringLiteral("Further steps omitted"),
                                     QStringLiteral("only the first %1 steps are recorded").arg(MaxExecutionSteps),
                                     QDateTime::currentMSecsSinceEpoch()});
        }
        return;
    }
    m_executionSteps.append({description, result, QDateTime::currentMSecsSinceEpoch()});
}

void AlgorithmResult::setInputParameters(const QJsonObject& params)
{
    m_inputParameters = params;
}

void AlgorithmResult::setDetails(const QVariantMap& details)
{
    m_details = details;
}

AlgorithmType AlgorithmResult::getAlgorithmType() const
{
    return m_algorithmType;
}

ResultStatus AlgorithmResult::getStatus() const
{
    return m_status;
}

QVariant AlgorithmResult::getMainResult() const
{
    return m_mainResult;
}

QString AlgorithmResult::getErrorMessage() const
{
    return m_errorMessage;
}

qint64 AlgorithmResult::getExecutionTime() const
{
    return m_executionTime;
}

QVector<ExecutionStep> AlgorithmResult::getExecutionSteps() const
{
    return m_executionSteps;
}

QJsonObject AlgorithmResult::getInputParameters() const
{
    return m_inputParameters;
}

QVariantMap AlgorithmResult::getDetails() const
{
    return m_details;
}

QString AlgorithmResult::getAlgorithmName() const
{
    return algorithmTypeToString(m_algorithmType);
}

QString AlgorithmResult::getStatusString() const
{
    return resultStatusToString(m_status);
}

QString AlgorithmResult::formatResult() const
{
    if (m_status != ResultStatus::Success) {
        return QString("Error: %1").arg(m_errorMessage);
    }

    const QString value = m_mainResult.toString();  // exact for 64-bit integers
    switch (m_algorithmType) {
        case AlgorithmType::GCD:
            return QString("GCD = %1").arg(value);
        case AlgorithmType::ExtendedGCD:
            if (m_mainResult.typeId() == QMetaType::QVariantMap) {
                const auto map = m_mainResult.toMap();
                return QString("GCD = %1, x = %2, y = %3")
                    .arg(map["gcd"].toString(), map["x"].toString(), map["y"].toString());
            }
            break;
        case AlgorithmType::ModularInverse:
            return QString("Inverse = %1").arg(value);
        case AlgorithmType::ModularExponentiation:
            return QString("Result = %1").arg(value);
        case AlgorithmType::PrimalityTest:
            return m_mainResult.toBool() ? "Prime" : "Not prime";
        case AlgorithmType::PrimeSieve:
            if (m_mainResult.typeId() == QMetaType::QVariantList) {
                return QString("Found %1 primes").arg(m_mainResult.toList().size());
            }
            break;
        case AlgorithmType::EulerTotient:
            return QString("φ(n) = %1").arg(value);
        case AlgorithmType::MatrixExponentiation:
            return QString("a(n) = %1").arg(value);
        case AlgorithmType::CubeFreeCheck:
            return m_mainResult.toBool() ? "Cube-free" : "Not cube-free";
        case AlgorithmType::DivisorFunction:
            return QString("d(n) = %1").arg(value);  // a count of divisors, not a sum
        case AlgorithmType::LCMSum:
            return QString("Sum = %1").arg(value);
    }
    return value;
}

QJsonObject AlgorithmResult::toJson() const
{
    QJsonObject json;
    json["algorithm"] = algorithmTypeToString(m_algorithmType);
    json["status"] = resultStatusToString(m_status);
    json["executionTime"] = m_executionTime;
    json["timestamp"] = m_startTime.toString(Qt::ISODate);

    if (m_status == ResultStatus::Success) {
        json["result"] = QJsonValue::fromVariant(m_mainResult);
        if (!m_details.isEmpty()) {
            json["details"] = QJsonObject::fromVariantMap(m_details);
        }
    } else {
        json["error"] = m_errorMessage;
    }

    json["input"] = m_inputParameters;

    QJsonArray stepsArray;
    for (const auto& step : m_executionSteps) {
        QJsonObject stepObj;
        stepObj["description"] = step.description;
        stepObj["result"] = step.result;
        stepObj["timestamp"] = step.timestamp;
        stepsArray.append(stepObj);
    }
    json["steps"] = stepsArray;

    return json;
}

static QString jsonValueText(const QJsonValue& value)
{
    if (value.isString()) {
        return value.toString();
    }
    return value.toVariant().toString();  // keeps 64-bit integers exact
}

QString AlgorithmResult::toFormattedString() const
{
    QString output = QString("# %1\n\n").arg(getAlgorithmName());
    output += QString("- Status: %1\n").arg(getStatusString());
    output += QString("- Computed: %1\n").arg(m_startTime.toString(Qt::ISODate));
    output += QString("- Execution time: %1 ms\n").arg(m_executionTime);

    if (!m_inputParameters.isEmpty()) {
        output += "\n## Input\n\n";
        for (auto it = m_inputParameters.begin(); it != m_inputParameters.end(); ++it) {
            output += QString("- %1 = %2\n").arg(it.key(), jsonValueText(it.value()));
        }
    }

    output += "\n## Result\n\n" + formatResult() + "\n";

    if (!m_executionSteps.isEmpty()) {
        output += "\n## Steps\n\n";
        for (int i = 0; i < m_executionSteps.size(); ++i) {
            const auto& step = m_executionSteps[i];
            output += QString("%1. %2").arg(i + 1).arg(step.description);
            if (!step.result.isEmpty()) {
                output += QString(": `%1`").arg(step.result);
            }
            output += "\n";
        }
    }

    return output;
}

// Integers beyond 2^53 - 1 do not survive the conversion to a JavaScript number: pass them as text.
static QVariant forQml(const QVariant& value)
{
    constexpr qlonglong exactInDouble = 9007199254740991LL;  // 2^53 - 1
    switch (value.typeId()) {
        case QMetaType::LongLong:
        case QMetaType::Long:
        case QMetaType::Int: {
            const qlonglong v = value.toLongLong();
            return (v > exactInDouble || v < -exactInDouble) ? QVariant(value.toString()) : value;
        }
        case QMetaType::ULongLong:
        case QMetaType::ULong:
        case QMetaType::UInt:
            return value.toULongLong() > static_cast<qulonglong>(exactInDouble) ? QVariant(value.toString()) : value;
        case QMetaType::QVariantMap: {
            QVariantMap map = value.toMap();
            for (auto it = map.begin(); it != map.end(); ++it) {
                it.value() = forQml(it.value());
            }
            return map;
        }
        case QMetaType::QVariantList: {
            QVariantList list = value.toList();
            for (auto& item : list) {
                item = forQml(item);
            }
            return list;
        }
        default:
            return value;
    }
}

QVariantMap AlgorithmResult::toVariantMap() const
{
    QVariantList stepList;
    for (const auto& step : m_executionSteps) {
        stepList.append(QVariantMap{{"description", step.description}, {"result", step.result}});
    }

    return {
        {"algorithmName", getAlgorithmName()},
        {"algorithmType", static_cast<int>(m_algorithmType)},
        {"statusString", getStatusString()},
        {"success", m_status == ResultStatus::Success},
        {"errorMessage", m_errorMessage},
        {"executionTime", m_executionTime},
        {"inputParameters", forQml(m_inputParameters.toVariantMap())},
        {"mainResult", forQml(m_mainResult)},
        {"resultText", formatResult()},
        {"executionSteps", stepList},
        {"details", forQml(m_details)},
        {"timestamp", m_startTime.toString("yyyy-MM-dd HH:mm:ss")},
    };
}

QString AlgorithmResult::algorithmTypeToString(AlgorithmType type)
{
    switch (type) {
        case AlgorithmType::GCD: return "Greatest Common Divisor";
        case AlgorithmType::ExtendedGCD: return "Extended Euclidean Algorithm";
        case AlgorithmType::ModularInverse: return "Modular Inverse";
        case AlgorithmType::ModularExponentiation: return "Modular Exponentiation";
        case AlgorithmType::PrimalityTest: return "Primality Test";
        case AlgorithmType::PrimeSieve: return "Prime Sieve";
        case AlgorithmType::EulerTotient: return "Euler's Totient Function";
        case AlgorithmType::MatrixExponentiation: return "Matrix Exponentiation";
        case AlgorithmType::CubeFreeCheck: return "Cube-Free Number Check";
        case AlgorithmType::DivisorFunction: return "Divisor Function";
        case AlgorithmType::LCMSum: return "LCM Sum";
    }
    return "Unknown Algorithm";
}

QString AlgorithmResult::resultStatusToString(ResultStatus status)
{
    switch (status) {
        case ResultStatus::Success: return "Success";
        case ResultStatus::Error: return "Error";
        case ResultStatus::Timeout: return "Timeout";
        case ResultStatus::InvalidInput: return "Invalid Input";
    }
    return "Unknown";
}
