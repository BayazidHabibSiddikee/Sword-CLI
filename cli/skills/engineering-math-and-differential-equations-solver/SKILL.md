---
name: engineering-math-and-differential-equations-solver
description: Solve engineering calculations and differential-equation problems with explicit assumptions, unit tracking, independent checks, and documented tolerances.
---

# Engineering Math and Differential Equations

Use this skill for algebraic engineering calculations, linear systems, numerical methods, ordinary differential equations, and control-system calculations.

## Workflow

1. Restate the requested quantity, supplied inputs, units, initial or boundary conditions, and required tolerance.
2. Choose and name the governing equation or numerical method. Explain why its assumptions fit the supplied problem.
3. Preserve units through every conversion and intermediate result. Keep precision through the calculation and round only the final answer to a justified precision.
4. Show enough intermediate work to reproduce the result. For a numerical method, state the step size, stopping condition, and convergence or conditioning limitations that matter.
5. Check the result independently where practical: substitute it back into the original equation, compare with a second method, or use dimensional and limiting-case checks.
6. For differential equations and control calculations, state the model, parameters, initial conditions, coordinate/sign convention, and stability assumptions. Do not infer real-world stability from an incomplete model.

## Output

Return the result and units, the method, key assumptions, a verification check, and any unmet data requirement. Label approximations and numerical error separately from input uncertainty. Do not claim that a calculation was independently validated unless the check is shown.
