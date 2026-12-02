#include "worker_thread.h"

#include <algorithm>
#include <stdexcept>

static const std::vector<Complex>& require_hints(const std::vector<Complex>& hints)
{
    if (hints.empty())
        throw std::invalid_argument("WorkerThread needs at least one hint");
    return hints;
}

WorkerThread::WorkerThread(int id, const std::vector<Complex>& _hints) :
    hints(require_hints(_hints)),
    samples_so_far(0),
    mt(static_cast<std::mt19937::result_type>(id)),
    dist(-p.fuzz, p.fuzz),
    hint_dist(0, _hints.size() - 1)
{}

void WorkerThread::start()
{
    t = std::thread(&WorkerThread::compute, this);
}


void WorkerThread::record(const Complex& o)
{
    int d = 0;

    Complex c {0.0, 0.0};

    while (!escaped(c) && d < p.depth)
    {
        recurse(c, o);

        int i = get_i(c.r);
        int j = get_j(c.i);

        if (in_bounds(i) && in_bounds(j))
        {
            point_map[p.dim*j + i]++;
        }

        d++;
    }
}

Complex WorkerThread::get_rand()
{
    Complex hint = hints[hint_dist(mt)];

    hint.r += dist(mt);
    hint.i += dist(mt);
    return hint;
}

void WorkerThread::compute()
{
    bool finished = false;

    while (not finished)
    {
        finished = iteration();
    }
}

bool WorkerThread::iteration()
{
    const int batch = std::min(p.samples_per_iteration, p.samples - samples_so_far);
    for (int i=0; i<batch; i++)
    {
        Complex cur {0.0, 0.0};
        Complex original = get_rand();

        for (int d=0; d<p.depth; d++)
        {
            recurse(cur, original);

            if (escaped(cur))
            {
                if (d > p.min_depth)
                {
                    record(original);
                }
                break;
            }
        }
    }

    samples_so_far += batch;

    return samples_so_far >= p.samples;
}

void WorkerThread::finish()
{
    if (t.joinable())
    {
        t.join();
    }
}

WorkerThread::~WorkerThread()
{
    finish();
}
