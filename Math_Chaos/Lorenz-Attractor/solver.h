#ifndef LORENZ_SOLVER_H
#define LORENZ_SOLVER_H

#include <string>
#include <vector>

#include "vector.hpp"

class DiffFunction
{
protected:
	std::vector<double> params;
	std::vector<std::string> paramNames;
public:
	virtual Vector applyFunction(double t, Vector previousPoint);
	std::vector<double> &getParams();
	std::vector<std::string> &getParamNames();
};

class Lorenz : public DiffFunction {

public:
	Lorenz(double sigma, double r, double b);
	Vector applyFunction(double t, Vector previousPoint);
};

class Solver 
{
public:
	virtual void step(double &t, Vector &y, double &h);	
};



class SolverRungeKutta2 : public Solver {
public:
	void step(double &t, Vector &y, double &h);	
};

// Integrators selectable with the 'i' key: index into solverNames.
const int NUM_SOLVERS = 6;
extern const char *solverNames[NUM_SOLVERS];
extern int solver;

// Advances y from t to t + h with the current solver (h is not changed).
void step(double &t, Vector &y, double &h);

#endif
