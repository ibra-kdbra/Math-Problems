import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import QtQuick.Controls.Material
import QtQuick.Dialogs

Pane {
    id: root
    padding: 24

    property var currentResult: null
    property var engine: null  // NumberTheoryEngine, used to export results

    Material.background: Material.color(Material.Grey, Material.Shade50)

    ColumnLayout {
        anchors.fill: parent
        spacing: 16

        // Tabs
        TabBar {
            id: resultTabBar
            Layout.fillWidth: true
            Material.background: "transparent"
            Material.accent: Material.primary
            
            TabButton { text: "Result" }
            TabButton { text: "Steps" }
            TabButton { text: "Explanation" }
            TabButton { text: "Visualization" }
        }

        // Content
        StackLayout {
            currentIndex: resultTabBar.currentIndex
            Layout.fillWidth: true
            Layout.fillHeight: true

            // 1. Result Tab
            ScrollView {
                id: resultScroll
                clip: true
                contentWidth: availableWidth

                ColumnLayout {
                    width: resultScroll.availableWidth
                    spacing: 16

                    // Welcome/Empty State
                    Rectangle {
                        visible: root.currentResult === null
                        Layout.fillWidth: true
                        height: 200
                        color: "transparent"
                        
                        Label {
                            anchors.centerIn: parent
                            text: "Select an algorithm and click Compute\nto see results here."
                            horizontalAlignment: Text.AlignHCenter
                            color: Material.color(Material.Grey, Material.Shade500)
                            font.pixelSize: 16
                        }
                    }

                    // Result Cards Repeater
                    Repeater {
                        model: resultCardModel
                        delegate: Rectangle {
                            Layout.fillWidth: true
                            height: childrenRect.height + 32
                            color: "white"
                            radius: 12
                            border.color: Material.color(Material.Grey, Material.Shade200)
                            border.width: 1

                            ColumnLayout {
                                width: parent.width
                                anchors.top: parent.top
                                anchors.margins: 16
                                spacing: 12

                                RowLayout {
                                    Layout.fillWidth: true
                                    Label {
                                        text: model.title
                                        font.pixelSize: 12
                                        color: Material.color(Material.Grey, Material.Shade700)
                                        Layout.fillWidth: true
                                    }
                                    
                                    Button {
                                        text: "COPY RESULT"
                                        font.pixelSize: 10
                                        font.bold: true
                                        flat: false
                                        height: 32
                                        leftPadding: 16
                                        rightPadding: 16
                                        Material.background: Material.color(Material.Blue, Material.Shade50)
                                        Material.foreground: Material.primary
                                        
                                        background: Rectangle {
                                            color: parent.down ? Material.color(Material.Blue, Material.Shade100) : Material.color(Material.Blue, Material.Shade50)
                                            radius: 16
                                            border.color: Material.primary
                                            border.width: 1
                                        }

                                        onClicked: {
                                            copyToClipboard(model.content)
                                        }
                                    }
                                }
                                
                                Label {
                                    text: model.content
                                    font.pixelSize: 24
                                    font.family: "Georgia" // Serif for math look
                                    color: Material.color(Material.Grey, Material.Shade900)
                                    wrapMode: Text.Wrap
                                    Layout.fillWidth: true
                                }
                            }
                        }
                    }


                    // Detail Button (Conditional)
                    Button {
                        visible: root.currentResult !== null && root.currentResult.success && root.currentResult.algorithmType === 1 // ExtendedGCD
                        text: "Show how the coefficients were found"
                        Layout.fillWidth: true
                        height: 48
                        onClicked: resultTabBar.currentIndex = 1  // Steps

                        background: Rectangle {
                            color: "#1e3a8a"
                            radius: 24
                        }
                        contentItem: Text {
                            text: parent.text
                            color: "white"
                            horizontalAlignment: Text.AlignHCenter
                            verticalAlignment: Text.AlignVCenter
                            font.bold: true
                        }
                    }

                    Item { Layout.fillHeight: true } // Spacer
                }
            }

            // 2. Steps Tab
            ScrollView {
                clip: true
                ListView {
                    model: root.currentResult ? root.currentResult.executionSteps : []
                    spacing: 12
                    delegate: Rectangle {
                        width: ListView.view.width
                        height: stepColumn.implicitHeight + 24
                        color: "white"
                        radius: 8
                        border.color: Material.color(Material.Grey, Material.Shade200)
                        border.width: 1

                        ColumnLayout {
                            id: stepColumn
                            anchors.fill: parent
                            anchors.margins: 12
                            spacing: 8

                            RowLayout {
                                Layout.fillWidth: true
                                Rectangle {
                                    width: 24
                                    height: 24
                                    radius: 12
                                    color: Material.primary
                                    Label {
                                        anchors.centerIn: parent
                                        text: (index + 1).toString()
                                        color: "white"
                                        font.bold: true
                                        font.pixelSize: 12
                                    }
                                }

                                Label {
                                    text: modelData.description
                                    font.bold: true
                                    color: Material.color(Material.Grey, Material.Shade800)
                                    Layout.fillWidth: true
                                    wrapMode: Text.Wrap
                                }
                            }

                            Label {
                                visible: modelData.result !== ""
                                text: modelData.result
                                font.family: "Monospace"
                                color: Material.accent
                                Layout.leftMargin: 32
                                Layout.fillWidth: true
                                wrapMode: Text.Wrap
                                background: Rectangle {
                                    color: Material.color(Material.Grey, Material.Shade100)
                                    radius: 4
                                }
                                padding: 8
                            }
                        }
                    }
                }
            }

            // 3. Explanation Tab
            ScrollView {
                id: explanationView
                clip: true
                contentWidth: availableWidth  // wrap to the view: no horizontal scrolling, no width binding loop
                TextArea {
                    readOnly: true
                    text: root.currentResult ? getAlgorithmExplanation(root.currentResult.algorithmType) : ""
                    wrapMode: Text.Wrap
                    background: null
                }
            }

            // 4. Visualization Tab
            Item {
                id: vizTab

                Loader {
                    anchors.fill: parent
                    sourceComponent: {
                        if (!root.currentResult) return defaultViz
                        if (!root.currentResult.success) return errorViz

                        switch(root.currentResult.algorithmType) {
                            case 0: return gcdViz
                            case 1: return extendedGcdViz
                            case 2: return modularClockViz
                            case 3: return modularClockViz
                            case 4: return primalityViz
                            case 5: return primeSieveViz
                            case 6: return eulerTotientViz
                            case 7: return matrixGridViz
                            case 8: return cubeFreeViz
                            case 9: return divisorCloudViz
                            default: return genericViz
                        }
                    }
                }

                Component {
                    id: defaultViz
                    Item {
                        Label {
                            anchors.centerIn: parent
                            text: "Select an algorithm to see visualization"
                            color: Material.color(Material.Grey, Material.Shade500)
                        }
                    }
                }

                Component {
                    id: errorViz
                    Item {
                        ColumnLayout {
                            anchors.centerIn: parent
                            width: parent.width * 0.8
                            spacing: 12
                            Label { text: root.currentResult.statusString; font.pixelSize: 22; font.bold: true; color: "#b91c1c"; Layout.alignment: Qt.AlignHCenter }
                            Label { text: root.currentResult.errorMessage; wrapMode: Text.Wrap; horizontalAlignment: Text.AlignHCenter; Layout.fillWidth: true }
                        }
                    }
                }

                Component {
                    id: gcdViz
                    ColumnLayout {
                        id: gcdBars
                        anchors.fill: parent
                        anchors.margins: 32
                        spacing: 24
                        // Bar heights use |a| and |b|; the exact values are in the labels and the Steps tab.
                        property real magA: Math.abs(Number(root.currentResult.inputParameters.a))
                        property real magB: Math.abs(Number(root.currentResult.inputParameters.b))
                        property real tallest: Math.max(magA, magB, 1)
                        Label { text: "Euclidean Bar Visualization"; font.pixelSize: 20; font.bold: true; Layout.alignment: Qt.AlignHCenter }
                        RowLayout {
                            Layout.fillWidth: true; Layout.preferredHeight: 250; spacing: 50
                            ColumnLayout {
                                Layout.fillWidth: true; Layout.alignment: Qt.AlignBottom; spacing: 10
                                Rectangle {
                                    Layout.fillWidth: true
                                    Layout.preferredHeight: Math.max(2, gcdBars.magA / gcdBars.tallest * 200)
                                    color: Material.primary; radius: 8; Layout.alignment: Qt.AlignBottom
                                    Behavior on Layout.preferredHeight { NumberAnimation { duration: 500; easing.type: Easing.InOutQuad } }
                                }
                                Label { text: "a=" + root.currentResult.inputParameters.a; font.bold: true; Layout.alignment: Qt.AlignHCenter }
                            }
                            ColumnLayout {
                                Layout.fillWidth: true; Layout.alignment: Qt.AlignBottom; spacing: 10
                                Rectangle {
                                    Layout.fillWidth: true
                                    Layout.preferredHeight: Math.max(2, gcdBars.magB / gcdBars.tallest * 200)
                                    color: Material.accent; radius: 8; Layout.alignment: Qt.AlignBottom
                                    Behavior on Layout.preferredHeight { NumberAnimation { duration: 500; easing.type: Easing.InOutQuad } }
                                }
                                Label { text: "b=" + root.currentResult.inputParameters.b; font.bold: true; Layout.alignment: Qt.AlignHCenter }
                            }
                        }
                        Label {
                            text: "gcd = " + root.currentResult.mainResult + "   (" + Math.max(0, root.currentResult.executionSteps.length - 1) + " steps, see the Steps tab)"
                            font.pixelSize: 16; Layout.alignment: Qt.AlignHCenter
                        }
                    }
                }

                Component {
                    id: extendedGcdViz
                    Item {
                        ColumnLayout {
                            anchors.centerIn: parent
                            spacing: 30
                            width: parent.width * 0.8
                            Label { text: "Bézout's identity"; font.pixelSize: 24; font.bold: true; Layout.alignment: Qt.AlignHCenter }
                            RowLayout {
                                spacing: 15; Layout.alignment: Qt.AlignHCenter
                                ColumnLayout {
                                    Label { text: "(" + root.currentResult.mainResult.x + ")"; font.pixelSize: 28; color: Material.primary; font.bold: true }
                                    Label { text: "x"; font.italic: true; Layout.alignment: Qt.AlignHCenter }
                                }
                                Label { text: "×"; font.pixelSize: 24 }
                                Label { text: root.currentResult.inputParameters.a; font.pixelSize: 28 }
                                Label { text: "+"; font.pixelSize: 24 }
                                ColumnLayout {
                                    Label { text: "(" + root.currentResult.mainResult.y + ")"; font.pixelSize: 28; color: Material.primary; font.bold: true }
                                    Label { text: "y"; font.italic: true; Layout.alignment: Qt.AlignHCenter }
                                }
                                Label { text: "×"; font.pixelSize: 24 }
                                Label { text: root.currentResult.inputParameters.b; font.pixelSize: 28 }
                                Label { text: "="; font.pixelSize: 24 }
                                Label { text: root.currentResult.mainResult.gcd; font.pixelSize: 32; color: Material.accent; font.bold: true }
                            }
                        }
                    }
                }

                Component {
                    id: modularClockViz
                    Item {
                        id: clockRoot
                        // Residues 0 .. m-1 around a circle. Up to 60 of them are drawn as dots; the
                        // result is always placed at its true angle, 2π·r/m, so large moduli scale.
                        property real m: Number(root.currentResult.algorithmType === 2 ? root.currentResult.inputParameters.m : root.currentResult.inputParameters.modulus)
                        property real res: Number(root.currentResult.mainResult)
                        onMChanged: clockCanvas.requestPaint()
                        onResChanged: clockCanvas.requestPaint()

                        Canvas {
                            id: clockCanvas
                            anchors.fill: parent
                            onPaint: {
                                var ctx = getContext("2d");
                                ctx.clearRect(0, 0, width, height);
                                var cx = width / 2;
                                var cy = height / 2;
                                var radius = Math.min(cx, cy) - 40;

                                // Draw circle
                                ctx.strokeStyle = "#ddd";
                                ctx.lineWidth = 2;
                                ctx.beginPath();
                                ctx.arc(cx, cy, radius, 0, 2 * Math.PI);
                                ctx.stroke();

                                // Draw the residues (all of them when m <= 60, else 60 evenly spaced marks)
                                var points = Math.min(clockRoot.m, 60);
                                for (var i = 0; i < points; i++) {
                                    var angle = (i / points) * 2 * Math.PI - Math.PI / 2;
                                    ctx.fillStyle = "#999";
                                    ctx.beginPath();
                                    ctx.arc(cx + radius * Math.cos(angle), cy + radius * Math.sin(angle), 4, 0, 2 * Math.PI);
                                    ctx.fill();
                                }

                                // The result at its true position
                                var a = (clockRoot.res / clockRoot.m) * 2 * Math.PI - Math.PI / 2;
                                ctx.fillStyle = Material.primary;
                                ctx.beginPath();
                                ctx.arc(cx + radius * Math.cos(a), cy + radius * Math.sin(a), 9, 0, 2 * Math.PI);
                                ctx.fill();
                            }
                        }
                        Column {
                            anchors.centerIn: parent
                            spacing: 6
                            Label {
                                anchors.horizontalCenter: parent.horizontalCenter
                                text: "mod " + (root.currentResult.algorithmType === 2 ? root.currentResult.inputParameters.m : root.currentResult.inputParameters.modulus)
                                font.bold: true; color: Material.color(Material.Grey, Material.Shade600)
                            }
                            Label {
                                anchors.horizontalCenter: parent.horizontalCenter
                                text: "result " + root.currentResult.mainResult
                                color: Material.primary; font.bold: true
                            }
                            Label {
                                anchors.horizontalCenter: parent.horizontalCenter
                                visible: clockRoot.m > 60
                                text: "(60 of the " + (root.currentResult.algorithmType === 2 ? root.currentResult.inputParameters.m : root.currentResult.inputParameters.modulus) + " residues marked)"
                                font.pixelSize: 11; color: Material.color(Material.Grey, Material.Shade500)
                            }
                        }
                    }
                }

                Component {
                    id: eulerTotientViz
                    ColumnLayout {
                        id: totientView
                        anchors.fill: parent; anchors.margins: 20; spacing: 12
                        // k is coprime to n exactly when no prime factor of n divides it.
                        property var primes: root.currentResult.details.primeFactors.map(function(f) { return Number(f.prime) })
                        Label {
                            text: "Integers 1 … " + Math.min(Number(root.currentResult.inputParameters.n), 200) + " coprime to n = " + root.currentResult.inputParameters.n + " are highlighted"
                            wrapMode: Text.Wrap; Layout.fillWidth: true
                        }
                        Flow {
                            Layout.fillWidth: true; Layout.fillHeight: true; spacing: 10
                            Repeater {
                                model: Math.min(Number(root.currentResult.inputParameters.n), 200)
                                delegate: Rectangle {
                                    property bool coprime: totientView.primes.every(function(p) { return (index + 1) % p !== 0 })
                                    width: 30; height: 30; radius: 15
                                    color: coprime ? Material.primary : Material.color(Material.Grey, Material.Shade200)
                                    Label { anchors.centerIn: parent; text: index + 1; color: parent.coprime ? "white" : "black"; font.pixelSize: 10 }
                                }
                            }
                        }
                    }
                }

                Component {
                    id: primalityViz
                    Item {
                        id: primalityView
                        property var details: root.currentResult.details
                        property string n: String(root.currentResult.inputParameters.n)
                        ColumnLayout {
                            anchors.centerIn: parent; spacing: 20; width: parent.width * 0.8
                            Label {
                                text: Number(primalityView.details.sqrtBound) > 0
                                      ? "Trial division by 2, 3 and 6k ± 1 up to √n ≈ " + primalityView.details.sqrtBound
                                      : "Numbers below 2 are not prime"
                                font.pixelSize: 18; color: Material.primary; wrapMode: Text.Wrap; Layout.fillWidth: true; horizontalAlignment: Text.AlignHCenter
                            }
                            Label {
                                text: root.currentResult.mainResult
                                      ? "No divisor found: " + primalityView.n + " is prime"
                                      : (Number(primalityView.details.smallestFactor) > 0
                                         ? "Smallest factor " + primalityView.details.smallestFactor + ": " + primalityView.n + " is not prime"
                                         : primalityView.n + " is not prime")
                                font.bold: true; font.pixelSize: 22; color: root.currentResult.mainResult ? "green" : "red"
                                wrapMode: Text.Wrap; Layout.fillWidth: true; horizontalAlignment: Text.AlignHCenter
                            }
                        }
                    }
                }

                Component {
                    id: matrixGridViz
                    Item {
                        id: matrixView
                        property var matrix: root.currentResult.details.matrix
                        property int k: matrix.length
                        ColumnLayout {
                            anchors.centerIn: parent; spacing: 20
                            Label { text: "Companion matrix T of a(n) = " + root.currentResult.inputParameters.coefficients.split(", ").map(function(c, i) { return c + "·a(n−" + (i + 1) + ")" }).join(" + "); font.bold: true; Layout.alignment: Qt.AlignHCenter }
                            Rectangle {
                                Layout.alignment: Qt.AlignHCenter
                                implicitWidth: grid.implicitWidth + 24; implicitHeight: grid.implicitHeight + 24
                                border.color: "black"; border.width: 2; color: "transparent"
                                GridLayout {
                                    id: grid
                                    anchors.centerIn: parent; columns: matrixView.k; columnSpacing: 16; rowSpacing: 8
                                    Repeater {
                                        model: [].concat.apply([], matrixView.matrix)
                                        Label { text: modelData; font.pixelSize: 22; Layout.alignment: Qt.AlignCenter }
                                    }
                                }
                            }
                            Label {
                                text: "(a(n−k+1), …, a(n)) = T^" + Math.max(0, Number(root.currentResult.inputParameters.n) - matrixView.k + 1)
                                      + " · (" + root.currentResult.inputParameters.initialTerms + ")"
                                font.italic: true; Layout.alignment: Qt.AlignHCenter
                            }
                            Label {
                                text: "a(" + root.currentResult.inputParameters.n + ") = " + root.currentResult.mainResult
                                      + (Number(root.currentResult.details.modulus) > 0 ? "  (mod " + root.currentResult.details.modulus + ")" : "")
                                font.pixelSize: 20; font.bold: true; color: Material.primary; Layout.alignment: Qt.AlignHCenter
                            }
                        }
                    }
                }

                Component {
                    id: cubeFreeViz
                    Item {
                        ColumnLayout {
                            anchors.centerIn: parent; spacing: 16; width: parent.width * 0.8
                            Label {
                                text: root.currentResult.mainResult ? "Cube-free" : "Not cube-free"
                                font.pixelSize: 26; font.bold: true; color: root.currentResult.mainResult ? "green" : "red"; Layout.alignment: Qt.AlignHCenter
                            }
                            Label {
                                property string k: String(root.currentResult.details.cubeDivisor)
                                text: root.currentResult.mainResult
                                      ? "No cube k³ with k > 1 divides " + root.currentResult.inputParameters.n
                                      : k + "³ = " + (Number(k) * Number(k) * Number(k)) + " divides " + root.currentResult.inputParameters.n
                                wrapMode: Text.Wrap; Layout.fillWidth: true; horizontalAlignment: Text.AlignHCenter; font.pixelSize: 16
                            }
                        }
                    }
                }

                Component {
                    id: divisorCloudViz
                    ColumnLayout {
                        id: divisorView
                        anchors.fill: parent; anchors.margins: 24; spacing: 12
                        property var divisors: root.currentResult.details.divisors
                        Label {
                            text: "d(" + root.currentResult.inputParameters.n + ") = " + root.currentResult.mainResult + " divisors"
                                  + (root.currentResult.details.divisorsTruncated || divisorView.divisors.length > 200 ? " (the first " + Math.min(divisorView.divisors.length, 200) + " are shown)" : "")
                            font.bold: true; wrapMode: Text.Wrap; Layout.fillWidth: true
                        }
                        Flickable {
                            Layout.fillWidth: true; Layout.fillHeight: true; clip: true
                            contentHeight: cloud.height
                            Flow {
                                id: cloud
                                width: parent.width; spacing: 16
                                Repeater {
                                    model: divisorView.divisors.slice(0, 200)
                                    delegate: Rectangle {
                                        id: bubble
                                        width: Math.max(60, txt.implicitWidth + 20); height: 40; radius: 20
                                        color: Material.accent
                                        Label { id: txt; anchors.centerIn: parent; text: modelData; color: "white"; font.bold: true }
                                        scale: 0; Component.onCompleted: scaleAnim.start()
                                        NumberAnimation { id: scaleAnim; target: bubble; property: "scale"; to: 1; duration: 500; easing.type: Easing.OutBack }
                                    }
                                }
                            }
                        }
                    }
                }

                Component {
                    id: primeSieveViz
                    ScrollView {
                        id: sieveView
                        clip: true
                        contentWidth: availableWidth
                        // The primes up to 500 as a lookup table (mainResult is sorted).
                        property var isPrime: {
                            var table = {}
                            var primes = root.currentResult.mainResult
                            for (var i = 0; i < primes.length && Number(primes[i]) <= 500; i++) table[Number(primes[i])] = true
                            return table
                        }
                        Flow {
                            width: sieveView.availableWidth - 40; x: 20; spacing: 5; topPadding: 20
                            Repeater {
                                model: Math.max(0, Math.min(Number(root.currentResult.inputParameters.limit) + 1, 501))
                                delegate: Rectangle {
                                    visible: index > 1
                                    width: 35; height: 35; radius: 4
                                    color: isP ? Material.primary : "white"
                                    border.color: isP ? Material.primary : "#ddd"
                                    property bool isP: sieveView.isPrime[index] === true
                                    Label { anchors.centerIn: parent; text: index; color: parent.isP ? "white" : "#666"; font.bold: parent.isP }
                                    Behavior on color { ColorAnimation { duration: 300 } }
                                }
                            }
                        }
                    }
                }

                Component {
                    id: genericViz
                    Item {
                        ColumnLayout {
                            anchors.centerIn: parent; spacing: 20
                            Label { text: "Execution Summary"; font.pixelSize: 22; font.bold: true; Layout.alignment: Qt.AlignHCenter }
                            Rectangle {
                                Layout.alignment: Qt.AlignHCenter
                                implicitWidth: Math.max(300, valueLabel.implicitWidth + 40); implicitHeight: 150; color: "white"; radius: 15; border.color: "#eee"
                                ColumnLayout {
                                    anchors.centerIn: parent
                                    Label { text: "Value"; font.pixelSize: 12; color: "#999" }
                                    Label { id: valueLabel; text: root.currentResult.resultText; font.pixelSize: 28; font.bold: true; color: Material.primary }
                                    Label { text: "Time: " + root.currentResult.executionTime + " ms"; font.italic: true }
                                }
                            }
                        }
                    }
                }
            }
        }

        // Bottom Action Bar
        Label {
            id: exportStatus
            visible: text !== ""
            Layout.fillWidth: true
            wrapMode: Text.Wrap
            font.pixelSize: 12
            color: Material.color(Material.Grey, Material.Shade700)
        }
        RowLayout {
            Layout.fillWidth: true; spacing: 12; visible: root.currentResult !== null
            Button {
                text: "Export (PDF, Markdown, JSON)"; Layout.fillWidth: true; height: 48
                enabled: root.engine !== null
                onClicked: exportDialog.open()
                background: Rectangle { color: "#1e3a8a"; radius: 24 }
                contentItem: Label { text: parent.text; color: "white"; horizontalAlignment: Text.AlignHCenter; verticalAlignment: Text.AlignVCenter; font.bold: true }
            }
            Button {
                text: "Clear"; Layout.preferredWidth: 120; height: 48
                background: Rectangle { color: Material.color(Material.Grey, Material.Shade200); radius: 24 }
                contentItem: Label { text: parent.text; color: Material.color(Material.Grey, Material.Shade800); horizontalAlignment: Text.AlignHCenter; verticalAlignment: Text.AlignVCenter; font.bold: true }
                onClicked: { root.currentResult = null; resultCardModel.clear(); exportStatus.text = "" }
            }
        }
    }

    FileDialog {
        id: exportDialog
        title: "Export the result"
        fileMode: FileDialog.SaveFile
        nameFilters: ["PDF document (*.pdf)", "Markdown report (*.md)", "JSON data (*.json)"]
        defaultSuffix: selectedNameFilter.extensions.length > 0 ? selectedNameFilter.extensions[0] : "pdf"
        onAccepted: root.exportTo(selectedFile)
    }

    // Writes the shown result to file (a URL); the format follows the file's extension.
    function exportTo(file) {
        if (!root.currentResult || !root.engine) return false
        var error = root.engine.exportResult(root.currentResult.id, file)
        exportStatus.text = error === "" ? "Saved " + decodeURIComponent(String(file).replace(/^file:\/\//, "")) : error
        return error === ""
    }

    ListModel { id: resultCardModel }

    function displayResult(result) {
        root.currentResult = result
        resultCardModel.clear()
        exportStatus.text = ""
        var inputParams = result.inputParameters
        var mainResult = result.mainResult

        if (!result.success) {
            resultCardModel.append({ "title": result.statusString, "content": result.errorMessage })
            resultTabBar.currentIndex = 0 // show the message
            return
        }

        switch(result.algorithmType) {
            case 0: resultCardModel.append({ "title": "Greatest Common Divisor", "content": "gcd(" + inputParams.a + ", " + inputParams.b + ") = " + mainResult }); break
            case 1:
                resultCardModel.append({ "title": "GCD", "content": String(mainResult.gcd) })
                resultCardModel.append({ "title": "Bézout Coefficients", "content": "x=" + mainResult.x + ", y=" + mainResult.y })
                break
            case 2: resultCardModel.append({ "title": "Modular Inverse", "content": inputParams.a + "⁻¹ mod " + inputParams.m + " = " + mainResult }); break
            case 3: resultCardModel.append({ "title": "Result", "content": inputParams.base + "^" + inputParams.exponent + " mod " + inputParams.modulus + " = " + mainResult }); break
            case 4: resultCardModel.append({ "title": "Primality", "content": inputParams.n + (mainResult ? " is prime" : " is not prime") }); break
            case 5: resultCardModel.append({ "title": "Primes Found", "content": mainResult.length + " primes up to " + inputParams.limit }); break
            case 6: resultCardModel.append({ "title": "φ(" + inputParams.n + ")", "content": String(mainResult) }); break
            case 7: resultCardModel.append({ "title": "Term of the recurrence", "content": "a(" + inputParams.n + ") = " + mainResult + (Number(inputParams.modulus) > 0 ? " (mod " + inputParams.modulus + ")" : "") }); break
            case 8: resultCardModel.append({ "title": "Cube-free?", "content": inputParams.n + (mainResult ? " is cube-free" : " is not cube-free") }); break
            case 9: resultCardModel.append({ "title": "Number of divisors", "content": "d(" + inputParams.n + ") = " + mainResult }); break
            case 10: resultCardModel.append({ "title": "LCM Sum", "content": "Σ lcm(i, " + inputParams.n + ") = " + mainResult }); break
            default: resultCardModel.append({ "title": "Result", "content": result.resultText })
        }
        resultTabBar.currentIndex = 3 // Switch to Visualization by default
    }

    function copyToClipboard(text) { textHelper.text = text; textHelper.selectAll(); textHelper.copy() }
    TextArea { id: textHelper; visible: false }

    function getAlgorithmExplanation(type) {
        var explanations = {
            0: "GCD: The largest positive integer that divides two numbers without remainder. Euclid's algorithm replaces (a, b) by (b, a mod b) until the remainder is 0; the Steps tab lists every division.",
            1: "Extended GCD: Finds GCD and coefficients x,y such that ax + by = gcd(a,b) (Bézout's identity). Each remainder of Euclid's algorithm is written as a combination of a and b.",
            2: "Modular Inverse: Finds x such that ax ≡ 1 (mod m). It exists exactly when gcd(a, m) = 1, and x is the Bézout coefficient of a, reduced into [0, m).",
            3: "Modular Exponentiation: Efficiently calculates (base^exp) mod m by square-and-multiply: one squaring per bit of the exponent, and one multiplication per 1 bit.",
            4: "Primality: Determines if a number is divisible only by 1 and itself, by trial division with 2, 3 and the numbers 6k ± 1 up to √n.",
            5: "Sieve: Efficiently finds all primes up to a limit by crossing out the multiples of each prime p, starting at p².",
            6: "Totient: Counts numbers up to n that are relatively prime to n: φ(n) = n ∏ (1 − 1/p) over the primes p dividing n.",
            7: "Matrix: Calculates linear recurrences a(n) = c1·a(n−1) + … + ck·a(n−k) in logarithmic time: the k×k companion matrix maps k consecutive terms to the next k, and its power is computed by repeated squaring.",
            8: "Cube-free: n is cube-free when no cube k³ with k > 1 divides it, i.e. every prime appears in n at most twice.",
            9: "Divisors: Finds all numbers that divide n evenly. If n = p1^e1 ⋯ pr^er, then d(n) = (e1 + 1) ⋯ (er + 1).",
            10: "LCM Sum: Σ lcm(i, n) for i = 1 … n. Grouping i by gcd(i, n) gives n/2 · (1 + Σ_{d|n} d·φ(d))."
        }
        return explanations[type] || "Mathematical details for this algorithm."
    }
}
