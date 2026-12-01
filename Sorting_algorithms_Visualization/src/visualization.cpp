#include "include/visualization.h"
#include "ui_widget.h"

#include <random>
#include <algorithm>

Widget::Widget(QWidget *parent) :
    QWidget(parent),
    ui(new Ui::Widget)
{
    ui->setupUi(this);

    //setting up scene
    scene = new QGraphicsScene(this);
    ui->cellsToSortBackground->setScene(scene);
    ui->cellsToSortBackground->verticalScrollBar()->blockSignals(true);
    ui->cellsToSortBackground->horizontalScrollBar()->blockSignals(true);

    //configuring variables
    appStates = -1; // (-1) - App started

    sceneHeight = ui->cellsToSortBackground->size().height();
    sceneWidth = ui->cellsToSortBackground->size().width();
    swaps = 0;

    //customize the ListWidget & set a QMap for sorting algorithms
    for(int i = 0; i < ui->algorithmSelection->count(); i++)
    {
      QListWidgetItem *item = ui->algorithmSelection->item(i);
      item->setSizeHint(QSize(item->sizeHint().width(), 50));
      AlgorithmList.insert(i, item->text());
    }

    //to improve UX
    ui->amountChanger->setDisabled(true);
    ui->delayChanger->setDisabled(true);
    ui->sortButton->setDisabled(true);

    //creating 100 columns with sorting delay == 1ms , setting them up
    columnsSetUp(1, 100);
}

void Widget::columnsSetUp(int ms, int n)
{
    //configuring variables
    ui->LabelSwaps_var->setNum(0);
    ui->LabelComparisons_var->setNum(0);

    sortDelay = ms;
    amountOfColumns = n;
    columnsWidth = sceneWidth / amountOfColumns;

    //setting up columns to sort
    columns.resize(static_cast<unsigned>(amountOfColumns));

    //setting up columns height: exactly one height per column
    columnsHeight = sorting::columnHeights(amountOfColumns, sceneHeight);

    //randomize an array
    std::random_device m_random;
    std::mt19937 e_random(m_random());
    std::shuffle(columnsHeight.begin(), columnsHeight.end(), e_random);

    //aplying columns to scene
    auto j = 0;
    auto k = 0.0;
    for(auto &p : columns)
    {
        p = new QGraphicsRectItem;
        p->setRect(k, (sceneHeight - columnsHeight[j]), columnsWidth , columnsHeight[j]);
        p->setBrush(QBrush(QColor(200, 150, 230, 255)));

        if(amountOfColumns <= 200)
            p->setPen(QPen(Qt::black, 2));
        else if(amountOfColumns > 200 && amountOfColumns <= 300)
            p->setPen(QPen(Qt::black, 1));
        else
            p->setPen(Qt::NoPen);

        scene->addItem(p);

        j++;
        k += columnsWidth;
    }
}

void Widget::removeColumns()
{
    // deleting an item also removes it from the scene
    for(auto &p : columns)
    {
        delete p;
        p = nullptr;
    }
    columns.clear();
    columnsHeight.clear();
}

void Widget::resetColumns(int ms, int n)
{
    stopThread();
    removeColumns();
    columnsSetUp(ms, n);
}

void Widget::stopThread()
{
    if (mThread)
    {
        mThread->requestInterruption();
        mThread->wait();
        // Drop the steps the stopped thread queued but the window has not drawn yet: they refer to
        // the old columns.
        QCoreApplication::removePostedEvents(this, QEvent::MetaCall);
        QCoreApplication::removePostedEvents(ui->LabelComparisons_var, QEvent::MetaCall);
    }
}

void Widget::threadUpdate(int ms, int key)
{
    stopThread();
    delete mThread;
    mThread = new Thread(ms, key, columnsHeight, this);

    connect(mThread, &Thread::swapped, this, &Widget::on_swapped);
    connect(mThread, &Thread::sortDone, this, &Widget::sortDone);
    connect(mThread, &Thread::compared, ui->LabelComparisons_var, qOverload<int>(&QLabel::setNum));
    connect(mThread, &Thread::changeButtonStatus, this, &Widget::sortButtonStatus);
}

void Widget::on_algorithmSelection_itemClicked(QListWidgetItem *item)
{
    if(appStates == -1)
    {
        ui->sortButton->setEnabled(true);
        ui->amountChanger->setEnabled(true);
        ui->delayChanger->setEnabled(true);

        appStates = 0;
        sortButtonStatus(appStates);
    }

    if(appStates == 0)
    {
        algorithmKey = AlgorithmList.key(item->text());
        ui->LabelSortingWith_var->setText(item->text());
    }
}

void Widget::on_amountChanger_valueChanged(int n)
{
    if(appStates == 0)
        resetColumns(sortDelay, n);
}

void Widget::on_delayChanger_valueChanged(int ms)
{
    if(appStates == 0)
        resetColumns(ms, static_cast<int>(amountOfColumns));
}


void Widget::on_sortButton_clicked()
{
    switch(appStates)
    {
        case 0:
            sortButtonStatus(1);
            swaps = 0;
            threadUpdate(sortDelay, algorithmKey);
            mThread->start();
            break;

        case 1:
            stopThread();
            sortButtonStatus(2);
            break;

        case 2:
            stopThread();
            removeColumns();
            columnsSetUp(sortDelay, static_cast<int>(amountOfColumns));
            sortButtonStatus(0);
            break;

        default:
            break;
    }
}

void Widget::sortButtonStatus(int state)
{
    QString buttonText;
    QString style;

    switch(state)
    {
    case 0:
        buttonText = "sort";
        ui->amountChanger->setEnabled(true);
        ui->delayChanger->setEnabled(true);
        ui->algorithmSelection->setEnabled(true);
        style = "background-color: rgba(255, 0, 68, 255); color: #fff";
        break;

    case 1:
        buttonText = "cancel";
        ui->amountChanger->setDisabled(true);
        ui->delayChanger->setDisabled(true);
        ui->algorithmSelection->setDisabled(true);
        style = "background-color: #000; color: #fff";
        break;

    case 2:
        buttonText = "new sort";
        ui->sortButton->setEnabled(true);
        style = "background-color: rgb(85, 0, 255); color: #fff";
        break;
    }

    appStates = state;
    ui->sortButton->setText(buttonText);
    ui->sortButton->setStyleSheet(style);
}

void Widget::on_swapped(int n, int k)
{
    const int size = static_cast<int>(columns.size());
    if (n < 0 || k < 0 || n >= size || k >= size)
        return;

    auto nRect = columns[n]->rect();
    auto kRect = columns[k]->rect();
    auto nColumnPos = nRect.left();
    auto kColumnPos = kRect.left();

    nRect.moveLeft(kColumnPos);
    kRect.moveLeft(nColumnPos);

    columns[n]->setRect(nRect);
    columns[k]->setRect(kRect);

    std::swap(columns[n], columns[k]);

    swaps++;
    ui->LabelSwaps_var->setNum(swaps);
}

void Widget::sortDone(int n)
{
    if (n < 0 || n >= static_cast<int>(columns.size()))
        return;
    columns[n]->setBrush(QBrush(QColor(0,200,0)));
}

Widget::~Widget()
{
    stopThread();
    delete ui;
}
