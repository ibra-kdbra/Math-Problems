import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import QtQuick.Controls.Material

Pane {
    id: root
    padding: 24

    property string currentAlgorithm: ""
    property string currentAlgorithmTitle: "Select an Algorithm"
    property string currentIcon: "⚡"
    property bool isComputing: false
    
    signal computeRequested(string algorithm, var params)

    // Fields accept only (partial) integers; the engine parses the text and reports empty input.
    RegularExpressionValidator { id: integerValidator; regularExpression: /^[+-]?[0-9]*$/ }
    RegularExpressionValidator { id: integerListValidator; regularExpression: /^[-+0-9, ]*$/ }

    // Helper to check visibility
    function isAlgo(list) {
        return list.includes(root.currentAlgorithm)
    }

    Material.background: Material.color(Material.Grey, Material.Shade50)

    // Main Card
    Rectangle {
        anchors.fill: parent
        color: "white"
        radius: 12
        border.color: Material.color(Material.Grey, Material.Shade200)
        border.width: 1

        ColumnLayout {
            anchors.fill: parent
            anchors.margins: 24
            spacing: 20

            // Header
            RowLayout {
                spacing: 16
                Label {
                    text: root.currentIcon
                    font.pixelSize: 32
                    color: Material.primary
                }
                Label {
                    text: root.currentAlgorithmTitle
                    font.pixelSize: 24
                    font.bold: true
                    color: Material.color(Material.Grey, Material.Shade900)
                }
            }

            // Input Fields Container
            ScrollView {
                id: inputScroll
                Layout.fillWidth: true
                Layout.fillHeight: true
                clip: true
                contentWidth: availableWidth  // fields span the panel; only vertical scrolling

                ColumnLayout {
                    width: inputScroll.availableWidth
                    spacing: 16

                    // Integer 'a'
                    ColumnLayout {
                        visible: isAlgo(["GCD", "ExtendedGCD", "ModularInverse"])
                        Layout.fillWidth: true
                        spacing: 8
                        Label { text: "Integer 'a'"; color: Material.color(Material.Grey, Material.Shade700) }
                        TextField {
                            id: inputA
                            validator: integerValidator
                            inputMethodHints: Qt.ImhFormattedNumbersOnly
                            placeholderText: "99"
                            Layout.fillWidth: true
                            color: "black"
                            selectByMouse: true
                            background: Rectangle {
                                color: Material.color(Material.Grey, Material.Shade100)
                                radius: 8
                                border.width: 0
                            }
                        }
                    }

                    // Integer 'b'
                    ColumnLayout {
                        visible: isAlgo(["GCD", "ExtendedGCD"])
                        Layout.fillWidth: true
                        spacing: 8
                        Label { text: "Integer 'b'"; color: Material.color(Material.Grey, Material.Shade700) }
                        TextField {
                            id: inputB
                            validator: integerValidator
                            inputMethodHints: Qt.ImhFormattedNumbersOnly
                            placeholderText: "78"
                            Layout.fillWidth: true
                            color: "black"
                            selectByMouse: true
                            background: Rectangle {
                                color: Material.color(Material.Grey, Material.Shade100)
                                radius: 8
                                border.width: 0
                            }
                        }
                    }

                    // Modulus 'm'
                    ColumnLayout {
                        visible: isAlgo(["ModularInverse"])
                        Layout.fillWidth: true
                        spacing: 8
                        Label { text: "Modulus 'm'"; color: Material.color(Material.Grey, Material.Shade700) }
                        TextField {
                            id: inputM
                            validator: integerValidator
                            inputMethodHints: Qt.ImhFormattedNumbersOnly
                            placeholderText: "Enter modulus"
                            Layout.fillWidth: true
                            color: "black"
                            selectByMouse: true
                            background: Rectangle {
                                color: Material.color(Material.Grey, Material.Shade100)
                                radius: 8
                                border.width: 0
                            }
                        }
                    }

                    // Base
                    ColumnLayout {
                        visible: isAlgo(["ModularExponentiation"])
                        Layout.fillWidth: true
                        spacing: 8
                        Label { text: "Base"; color: Material.color(Material.Grey, Material.Shade700) }
                        TextField {
                            id: inputBase
                            validator: integerValidator
                            inputMethodHints: Qt.ImhFormattedNumbersOnly
                            placeholderText: "Enter base"
                            Layout.fillWidth: true
                            color: "black"
                            selectByMouse: true
                            background: Rectangle {
                                color: Material.color(Material.Grey, Material.Shade100)
                                radius: 8
                                border.width: 0
                            }
                        }
                    }

                    // Exponent
                    ColumnLayout {
                        visible: isAlgo(["ModularExponentiation"])
                        Layout.fillWidth: true
                        spacing: 8
                        Label { text: "Exponent"; color: Material.color(Material.Grey, Material.Shade700) }
                        TextField {
                            id: inputExponent
                            validator: integerValidator
                            inputMethodHints: Qt.ImhFormattedNumbersOnly
                            placeholderText: "Enter exponent"
                            Layout.fillWidth: true
                            color: "black"
                            selectByMouse: true
                            background: Rectangle {
                                color: Material.color(Material.Grey, Material.Shade100)
                                radius: 8
                                border.width: 0
                            }
                        }
                    }

                    // Modulus (for exp)
                    ColumnLayout {
                        visible: isAlgo(["ModularExponentiation"])
                        Layout.fillWidth: true
                        spacing: 8
                        Label { text: "Modulus"; color: Material.color(Material.Grey, Material.Shade700) }
                        TextField {
                            id: inputModulus
                            validator: integerValidator
                            inputMethodHints: Qt.ImhFormattedNumbersOnly
                            placeholderText: "Enter modulus"
                            Layout.fillWidth: true
                            color: "black"
                            selectByMouse: true
                            background: Rectangle {
                                color: Material.color(Material.Grey, Material.Shade100)
                                radius: 8
                                border.width: 0
                            }
                        }
                    }

                    // Recurrence coefficients (matrix exponentiation)
                    ColumnLayout {
                        visible: isAlgo(["MatrixExponentiation"])
                        Layout.fillWidth: true
                        spacing: 8
                        Label { text: "Coefficients c1, c2, …, ck of a(n) = c1·a(n−1) + … + ck·a(n−k)"; color: Material.color(Material.Grey, Material.Shade700); wrapMode: Text.Wrap; Layout.fillWidth: true }
                        TextField {
                            id: inputCoefficients
                            validator: integerListValidator
                            placeholderText: "1, 1"
                            Layout.fillWidth: true
                            color: "black"
                            selectByMouse: true
                            background: Rectangle {
                                color: Material.color(Material.Grey, Material.Shade100)
                                radius: 8
                                border.width: 0
                            }
                        }
                    }

                    // Initial terms (matrix exponentiation)
                    ColumnLayout {
                        visible: isAlgo(["MatrixExponentiation"])
                        Layout.fillWidth: true
                        spacing: 8
                        Label { text: "Initial terms a(0), a(1), …, a(k−1)"; color: Material.color(Material.Grey, Material.Shade700) }
                        TextField {
                            id: inputInitialTerms
                            validator: integerListValidator
                            placeholderText: "0, 1"
                            Layout.fillWidth: true
                            color: "black"
                            selectByMouse: true
                            background: Rectangle {
                                color: Material.color(Material.Grey, Material.Shade100)
                                radius: 8
                                border.width: 0
                            }
                        }
                    }

                    // Modulus (matrix exponentiation, optional)
                    ColumnLayout {
                        visible: isAlgo(["MatrixExponentiation"])
                        Layout.fillWidth: true
                        spacing: 8
                        Label { text: "Modulus (optional; empty = exact 64-bit value)"; color: Material.color(Material.Grey, Material.Shade700) }
                        TextField {
                            id: inputRecurrenceModulus
                            validator: integerValidator
                            inputMethodHints: Qt.ImhFormattedNumbersOnly
                            placeholderText: "1000000007"
                            Layout.fillWidth: true
                            color: "black"
                            selectByMouse: true
                            background: Rectangle {
                                color: Material.color(Material.Grey, Material.Shade100)
                                radius: 8
                                border.width: 0
                            }
                        }
                    }

                    // N (Generic)
                    ColumnLayout {
                        visible: isAlgo(["PrimalityTest", "EulerTotient", "MatrixExponentiation", "DivisorFunction", "LCMSum", "CubeFreeCheck"])
                        Layout.fillWidth: true
                        spacing: 8
                        Label { text: "Integer 'n'"; color: Material.color(Material.Grey, Material.Shade700) }
                        TextField {
                            id: inputN
                            validator: integerValidator
                            inputMethodHints: Qt.ImhFormattedNumbersOnly
                            placeholderText: "Enter n"
                            Layout.fillWidth: true
                            color: "black"
                            selectByMouse: true
                            background: Rectangle {
                                color: Material.color(Material.Grey, Material.Shade100)
                                radius: 8
                                border.width: 0
                            }
                        }
                    }

                    // Limit
                    ColumnLayout {
                        visible: isAlgo(["PrimeSieve"])
                        Layout.fillWidth: true
                        spacing: 8
                        Label { text: "Limit"; color: Material.color(Material.Grey, Material.Shade700) }
                        TextField {
                            id: inputLimit
                            validator: integerValidator
                            inputMethodHints: Qt.ImhFormattedNumbersOnly
                            placeholderText: "Enter limit"
                            Layout.fillWidth: true
                            color: "black"
                            selectByMouse: true
                            background: Rectangle {
                                color: Material.color(Material.Grey, Material.Shade100)
                                radius: 8
                                border.width: 0
                            }
                        }
                    }

                    // Try Example Button
                    Button {
                        text: "Try Example: " + getExampleText(root.currentAlgorithm)
                        flat: true
                        Layout.alignment: Qt.AlignLeft
                        visible: root.currentAlgorithm !== ""
                        
                        background: Rectangle {
                            color: "transparent"
                            border.color: Material.primary
                            border.width: 1
                            radius: 20
                        }
                        contentItem: Text {
                            text: parent.text
                            color: Material.primary
                            horizontalAlignment: Text.AlignHCenter
                            verticalAlignment: Text.AlignVCenter
                            font.weight: Font.Medium
                        }

                        onClicked: setExampleValues(root.currentAlgorithm)
                    }

                    // Description Box
                    Rectangle {
                        Layout.fillWidth: true
                        Layout.preferredHeight: descriptionLabel.contentHeight + 24  // the wrapped height
                        color: Material.color(Material.Grey, Material.Shade100)
                        radius: 8
                        
                        RowLayout {
                            anchors.fill: parent
                            anchors.margins: 12
                            spacing: 12
                            
                            Label {
                                text: "❯"
                                color: Material.color(Material.Grey, Material.Shade500)
                                font.bold: true
                            }
                            
                            Label {
                                id: descriptionLabel
                                text: getAlgorithmDescription(root.currentAlgorithm)
                                wrapMode: Text.WordWrap
                                Layout.fillWidth: true
                                color: Material.color(Material.Grey, Material.Shade800)
                            }
                        }
                    }
                }
            }

            // Action Bar
            RowLayout {
                spacing: 12
                Layout.fillWidth: true

                Button {
                    id: computeButton
                    Layout.fillWidth: true
                    height: 48
                    enabled: !isComputing && root.currentAlgorithm !== ""
                    
                    background: Rectangle {
                        color: computeButton.enabled ? "#1e3a8a" : Material.color(Material.Grey, Material.Shade400) // Dark blue
                        radius: 24
                    }
                    
                    contentItem: RowLayout {
                        spacing: 8
                        anchors.centerIn: parent
                        
                        Label {
                            text: isComputing ? "Computing..." : "⚡ Compute"
                            color: "white"
                            font.bold: true
                        }
                        
                        BusyIndicator {
                            visible: isComputing
                            running: isComputing
                            Layout.preferredHeight: 20
                            Layout.preferredWidth: 20
                        }
                    }

                    onClicked: {
                        // Pass the text as typed: the engine parses it exactly (JavaScript numbers lose
                        // precision above 2^53) and reports empty or invalid fields instead of
                        // substituting defaults.
                        var params = {}

                        switch(root.currentAlgorithm) {
                            case "GCD":
                            case "ExtendedGCD":
                                params.a = inputA.text
                                params.b = inputB.text
                                break
                            case "ModularInverse":
                                params.a = inputA.text
                                params.m = inputM.text
                                break
                            case "ModularExponentiation":
                                params.base = inputBase.text
                                params.exponent = inputExponent.text
                                params.modulus = inputModulus.text
                                break
                            case "MatrixExponentiation":
                                params.coefficients = inputCoefficients.text
                                params.initialTerms = inputInitialTerms.text
                                params.n = inputN.text
                                params.modulus = inputRecurrenceModulus.text
                                break
                            case "PrimalityTest":
                            case "EulerTotient":
                            case "DivisorFunction":
                            case "LCMSum":
                            case "CubeFreeCheck":
                                params.n = inputN.text
                                break
                            case "PrimeSieve":
                                params.limit = inputLimit.text
                                break
                        }

                        root.computeRequested(root.currentAlgorithm, params)
                    }
                }

                Button {
                    text: "🗑 Clear"
                    Layout.preferredWidth: 100
                    height: 48
                    
                    background: Rectangle {
                        color: Material.color(Material.Grey, Material.Shade200)
                        radius: 24
                    }
                    contentItem: Text {
                        text: parent.text
                        color: Material.color(Material.Grey, Material.Shade700)
                        horizontalAlignment: Text.AlignHCenter
                        verticalAlignment: Text.AlignVCenter
                        font.bold: true
                    }
                    
                    onClicked: clearInputs()
                }
            }
        }
    }

    function showAlgorithm(algorithm) {
        root.currentAlgorithm = algorithm
        clearInputs()
        updateTitleAndIcon(algorithm)
    }
    
    function updateTitleAndIcon(algorithm) {
        var map = {
            "GCD": ["Greatest Common Divisor", "💎"],
            "ExtendedGCD": ["Extended GCD", "⚡"],
            "ModularInverse": ["Modular Inverse", "🔄"],
            "ModularExponentiation": ["Modular Exponentiation", "🚀"],
            "PrimalityTest": ["Primality Test", "❓"],
            "PrimeSieve": ["Generate Primes", "⚡"],
            "EulerTotient": ["Euler's Totient", "ϕ"],
            "MatrixExponentiation": ["Matrix Exponentiation", "▦"],
            "DivisorFunction": ["Divisor Function", "🔢"],
            "LCMSum": ["LCM Sum", "Σ"],
            "CubeFreeCheck": ["Cube Free Check", "🧊"]
        }
        
        if (map[algorithm]) {
            root.currentAlgorithmTitle = map[algorithm][0]
            root.currentIcon = map[algorithm][1]
        } else {
            root.currentAlgorithmTitle = "Select Algorithm"
            root.currentIcon = "🎓"
        }
    }

    function clearInputs() {
        inputA.text = ""
        inputB.text = ""
        inputM.text = ""
        inputBase.text = ""
        inputExponent.text = ""
        inputModulus.text = ""
        inputN.text = ""
        inputLimit.text = ""
        inputCoefficients.text = ""
        inputInitialTerms.text = ""
        inputRecurrenceModulus.text = ""
    }

    function getExampleText(algorithm) {
        switch(algorithm) {
            case "GCD": return "a=48, b=18"
            case "ExtendedGCD": return "a=99, b=78"
            case "ModularInverse": return "a=3, m=11"
            case "ModularExponentiation": return "2^10 mod 1000"
            case "PrimalityTest": return "n=17"
            case "PrimeSieve": return "limit=100"
            case "EulerTotient": return "n=12"
            case "MatrixExponentiation": return "Fibonacci, n=10"
            case "DivisorFunction": return "n=12"
            case "LCMSum": return "n=5"
            case "CubeFreeCheck": return "n=12"
            default: return ""
        }
    }
    
    function getAlgorithmDescription(algorithm) {
        switch(algorithm) {
            case "GCD": return "Finds the largest positive integer that divides each of the integers."
            case "ExtendedGCD": return "Finds x, y for ax+by=gcd(a,b)"
            case "ModularInverse": return "Finds x such that ax ≡ 1 (mod m)"
            case "ModularExponentiation": return "Computes (base^exponent) mod modulus efficiently."
            case "PrimalityTest": return "Determines if a number is prime."
            case "PrimeSieve": return "Generates all prime numbers up to the limit."
            case "EulerTotient": return "Counts positive integers up to n that are relatively prime to n."
            case "MatrixExponentiation": return "Computes the term a(n) of a linear recurrence by raising its companion matrix to a power in O(k³ log n). Coefficients 1, 1 with initial terms 0, 1 give the Fibonacci numbers; add a modulus for large n."
            case "DivisorFunction": return "Counts the number of divisors of n."
            case "LCMSum": return "Computes the sum of LCM(i, n) for 1 <= i <= n."
            case "CubeFreeCheck": return "Checks if n is not divisible by any perfect cube > 1."
            default: return "Select an algorithm to begin."
        }
    }

    function setExampleValues(algorithm) {
        switch(algorithm) {
            case "GCD":
                inputA.text = "48"
                inputB.text = "18"
                break
            case "ExtendedGCD":
                inputA.text = "99"
                inputB.text = "78"
                break
            case "ModularInverse":
                inputA.text = "3"
                inputM.text = "11"
                break
            case "ModularExponentiation":
                inputBase.text = "2"
                inputExponent.text = "10"
                inputModulus.text = "1000"
                break
            case "PrimalityTest":
                inputN.text = "17"
                break
            case "PrimeSieve":
                inputLimit.text = "100"
                break
            case "EulerTotient":
                inputN.text = "12"
                break
            case "MatrixExponentiation":
                inputCoefficients.text = "1, 1"
                inputInitialTerms.text = "0, 1"
                inputN.text = "10"
                inputRecurrenceModulus.text = ""
                break
            case "DivisorFunction":
                inputN.text = "12"
                break
            case "LCMSum":
                inputN.text = "5"
                break
            case "CubeFreeCheck":
                inputN.text = "12"
                break
        }
    }
}
