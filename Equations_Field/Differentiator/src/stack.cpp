#include "stack.hpp"

#include <pthread.h>

#include <exception>

namespace calc {

namespace {

struct Job {
    const std::function<void()>* task;
    std::exception_ptr failure;
};

void* entry(void* argument) {
    Job& job = *static_cast<Job*>(argument);
    try {
        (*job.task)();
    } catch (...) {
        job.failure = std::current_exception();
    }
    return nullptr;
}

}  // namespace

void run_with_large_stack(const std::function<void()>& task, std::size_t bytes) {
    Job job{&task, nullptr};
    pthread_attr_t attributes;
    pthread_t thread;
    bool started = false;
    if (pthread_attr_init(&attributes) == 0) {
        started = pthread_attr_setstacksize(&attributes, bytes) == 0 && pthread_create(&thread, &attributes, entry, &job) == 0;
        pthread_attr_destroy(&attributes);
    }
    if (!started) {
        task();
        return;
    }
    pthread_join(thread, nullptr);
    if (job.failure) std::rethrow_exception(job.failure);
}

}  // namespace calc
