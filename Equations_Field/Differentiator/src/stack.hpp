// Running code on a thread with a large stack. The calculus recurses along the expression tree,
// which may be as deep as limits::kMaxTreeDepth; a sanitizer build needs several kilobytes per level.

#pragma once

#include <cstddef>
#include <functional>

namespace calc {

inline constexpr std::size_t kLargeStack = std::size_t{256} << 20;     // address space, committed only when used

// Runs `task` on a new thread with a stack of `bytes` and waits for it. An exception thrown by the
// task is rethrown here. When the thread cannot be created the task runs on the calling thread.
void run_with_large_stack(const std::function<void()>& task, std::size_t bytes = kLargeStack);

}  // namespace calc
