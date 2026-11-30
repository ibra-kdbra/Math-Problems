#ifndef ALGORITHMRESULT_H
#define ALGORITHMRESULT_H

#include <QString>
#include <QVariant>
#include <QVariantMap>
#include <QVector>
#include <QDateTime>
#include <QJsonObject>
#include <QJsonDocument>

enum class AlgorithmType {
    GCD,
    ExtendedGCD,
    ModularInverse,
    ModularExponentiation,
    PrimalityTest,
    PrimeSieve,
    EulerTotient,
    MatrixExponentiation,
    CubeFreeCheck,
    DivisorFunction,
    LCMSum
};

enum class ResultStatus {
    Success,
    Error,
    Timeout,
    InvalidInput
};

struct ExecutionStep {
    QString description;
    QString result;
    qint64 timestamp;
};

class AlgorithmResult
{
public:
    AlgorithmResult(AlgorithmType type = AlgorithmType::GCD);
    ~AlgorithmResult() = default;

    // Most steps an algorithm records; longer runs end with one "... omitted" step.
    static constexpr int MaxExecutionSteps = 200;

    // Setters
    void setStatus(ResultStatus status);
    void setMainResult(const QVariant& result);
    void setErrorMessage(const QString& message);
    void setExecutionTime(qint64 milliseconds);
    void addExecutionStep(const QString& description, const QString& result = QString());
    void setInputParameters(const QJsonObject& params);
    void setDetails(const QVariantMap& details);

    // Getters
    AlgorithmType getAlgorithmType() const;
    ResultStatus getStatus() const;
    QVariant getMainResult() const;
    QString getErrorMessage() const;
    qint64 getExecutionTime() const;
    QVector<ExecutionStep> getExecutionSteps() const;
    QJsonObject getInputParameters() const;
    QVariantMap getDetails() const;

    // Utility methods
    QString getAlgorithmName() const;
    QString getStatusString() const;
    QString formatResult() const;
    QJsonObject toJson() const;
    QString toFormattedString() const;  // Markdown report: inputs, result and steps
    // Everything QML shows. 64-bit integers become decimal strings, because JavaScript numbers
    // are doubles and lose precision above 2^53.
    QVariantMap toVariantMap() const;

    // Static utility methods
    static QString algorithmTypeToString(AlgorithmType type);
    static QString resultStatusToString(ResultStatus status);

private:
    AlgorithmType m_algorithmType;
    ResultStatus m_status;
    QVariant m_mainResult;
    QString m_errorMessage;
    qint64 m_executionTime;
    QVector<ExecutionStep> m_executionSteps;
    QJsonObject m_inputParameters;
    QVariantMap m_details;
    QDateTime m_startTime;
    bool m_stepsTruncated = false;
};

#endif // ALGORITHMRESULT_H
