// Sparse Matrix Math: a header-only C++17 library of sparse matrices (coordinate and CSR storage),
// preconditioned Krylov solvers and Matrix Market input/output. Everything is in namespace SMM.
//
// Define SMM_MULTITHREADING (and link oneTBB) to run matrix-vector products, dot products and vector
// updates in parallel. The CMake target does this when SMM_WITH_MULTITHREADING is ON.
#pragma once

#include "smm/common.h"
#include "smm/triplet_matrix.h"
#include "smm/csr_matrix.h"
#include "smm/preconditioners.h"
#include "smm/solvers.h"
#include "smm/matrix_io.h"
