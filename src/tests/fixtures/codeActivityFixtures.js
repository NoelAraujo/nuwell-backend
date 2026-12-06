export const CODE_ACTIVITY_FIXTURE_VERSION = 1;

const PYTHON_EXAMPLE_SOURCE = `# Comentário de linha simples: Exemplo em Python
print("Olá, Universo")

"""
Comentário multilinha (docstring) em Python
Terceira lei de Kepler: T = a ** 1.5
"""
a_ua = 1.524
print("Marte: período de", round(a_ua ** 1.5, 2), "anos")`;
const PYTHON_TYPING_TEXT = `print("Olá, Universo")
a_ua = 1.524`;
const CPP_EXAMPLE_SOURCE = `#include <iostream>
#include <cmath>

int main() {
    // Comentário de linha simples
    std::cout << "Olá, Universo" << std::endl;

    /*
     * Comentário multilinha em C++
     * Terceira lei de Kepler: T = a^(3/2)
     */
    double a_ua = 0.723;
    std::cout << "Vênus: " << std::pow(a_ua, 1.5) << " anos" << std::endl;
    return 0;
}`;
const JULIA_EXAMPLE_SOURCE = `# Comentário de linha simples: Exemplo em Julia
println("Olá, Universo")

#=
Comentário multilinha em Julia
Terceira lei de Kepler: T = a^1.5
=#
a_ua = 5.203
println("Júpiter: período de ", a_ua^1.5, " anos")`;

export const codeActivityFixtures = [
  {
    fixtureVersion: CODE_ACTIVITY_FIXTURE_VERSION,
    id: "code-typing-basic",
    mode: "typing",
    sourceFile: "aula-exemplo/aula-01-hello-world/slide-2-python.py",
    expectedKind: "code.typing",
    expectedUnit: "chars",
    startRequest: {
      sessionId: "ABCD-1234",
      lessonId: "aula-01-hello-world",
      slideId: "slide-python-typing",
      slideTitle: "Python typing drill",
      language: "python",
      sourceCode: PYTHON_EXAMPLE_SOURCE,
      displayTextContent: PYTHON_EXAMPLE_SOURCE,
      typingTextContent: PYTHON_TYPING_TEXT,
      totalLines: PYTHON_EXAMPLE_SOURCE.split("\n").length,
      mode: "typing",
      durationSeconds: 600,
      maxStudents: 30,
    },
    reportRequest: {
      studentId: "student-typing-1",
      studentName: "Aluno Um",
      linesCompleted: PYTHON_TYPING_TEXT.length,
      totalLines: PYTHON_TYPING_TEXT.length,
      completedUnits: PYTHON_TYPING_TEXT.length,
      totalUnits: PYTHON_TYPING_TEXT.length,
      unit: "chars",
      tabCount: 2,
      progressPercent: 100,
      status: "done",
    },
    expectedProgress: {
      completed: 1,
      averageProgress: 100,
      status: "done",
      tabCount: 2,
    },
  },
  {
    fixtureVersion: CODE_ACTIVITY_FIXTURE_VERSION,
    id: "code-reconstruction-basic",
    mode: "reconstruction",
    sourceFile: "aula-exemplo/aula-01-hello-world/slide-3-cpp.cpp",
    expectedKind: "code.reconstruction",
    expectedUnit: "lines",
    startRequest: {
      sessionId: "WXYZ-9876",
      lessonId: "aula-01-hello-world",
      slideId: "slide-python-reconstruction",
      slideTitle: "C++ reconstruction drill",
      language: "cpp",
      sourceCode: CPP_EXAMPLE_SOURCE,
      displayTextContent: CPP_EXAMPLE_SOURCE,
      typingTextContent: CPP_EXAMPLE_SOURCE,
      totalLines: CPP_EXAMPLE_SOURCE.split("\n").length,
      mode: "reconstruction",
      durationSeconds: 600,
      maxStudents: 30,
    },
    reportRequest: {
      studentId: "student-reconstruction-1",
      studentName: "Aluno Dois",
      linesCompleted: 8,
      totalLines: CPP_EXAMPLE_SOURCE.split("\n").length,
      completedUnits: 8,
      totalUnits: CPP_EXAMPLE_SOURCE.split("\n").length,
      unit: "lines",
      progressPercent: 62,
      status: "typing",
    },
    expectedProgress: {
      completed: 0,
      averageProgress: 62,
      status: "typing",
      tabCount: 0,
    },
  },
  {
    fixtureVersion: CODE_ACTIVITY_FIXTURE_VERSION,
    id: "code-free-basic",
    mode: "free",
    sourceFile: "aula-exemplo/aula-01-hello-world/slide-1-julia.jl",
    expectedKind: "code.free",
    expectedUnit: "lines",
    startRequest: {
      sessionId: "FREE-0001",
      lessonId: "aula-01-hello-world",
      slideId: "slide-julia-free",
      slideTitle: "Julia free editing drill",
      language: "julia",
      sourceCode: JULIA_EXAMPLE_SOURCE,
      displayTextContent: JULIA_EXAMPLE_SOURCE,
      totalLines: JULIA_EXAMPLE_SOURCE.split("\n").length,
      mode: "free",
      durationSeconds: 600,
      maxStudents: 30,
    },
    reportRequest: {
      studentId: "student-free-1",
      studentName: "Aluno Três",
      linesCompleted: 4,
      totalLines: JULIA_EXAMPLE_SOURCE.split("\n").length,
      completedUnits: 4,
      totalUnits: JULIA_EXAMPLE_SOURCE.split("\n").length,
      unit: "lines",
      tabCount: 1,
      progressPercent: 44,
      status: "typing",
    },
    expectedProgress: {
      completed: 0,
      averageProgress: 44,
      status: "typing",
      tabCount: 1,
    },
  },
  {
    fixtureVersion: CODE_ACTIVITY_FIXTURE_VERSION,
    id: "code-gaps-basic",
    mode: "gaps",
    sourceFile: "aula-exemplo/aula-01-hello-world/slide-1-julia.jl",
    expectedKind: "code.gaps",
    expectedUnit: "items",
    startRequest: {
      sessionId: "GAPS-0001",
      lessonId: "aula-01-hello-world",
      slideId: "slide-julia-gaps",
      slideTitle: "Julia fill in the blanks",
      language: "julia",
      sourceCode: JULIA_EXAMPLE_SOURCE,
      displayTextContent: JULIA_EXAMPLE_SOURCE,
      totalLines: JULIA_EXAMPLE_SOURCE.split("\n").length,
      mode: "gaps",
      gaps: [{ start: 0, end: Math.min(8, JULIA_EXAMPLE_SOURCE.length) }],
      instructions: "Complete a lacuna.",
      allowRun: false,
      allowRetry: true,
      durationSeconds: 600,
      maxStudents: 30,
    },
    reportRequest: {
      studentId: "student-gaps-1",
      studentName: "Aluno Quatro",
      linesCompleted: 1,
      totalLines: 1,
      completedUnits: 1,
      totalUnits: 1,
      unit: "items",
      tabCount: 0,
      progressPercent: 100,
      status: "done",
    },
    expectedProgress: {
      completed: 1,
      averageProgress: 100,
      status: "done",
      tabCount: 0,
    },
  },
];

export function listCodeActivityFixtures() {
  return codeActivityFixtures;
}
