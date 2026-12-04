# Método de Newton-Raphson na Equação de Kepler

Como determinar numericamente a posição de um planeta em uma órbita elíptica.

---

## O problema da posição orbital

Conhecendo o tempo decorrido (anomalia média $M$) e a excentricidade $e$, queremos achar a anomalia excêntrica $E$:

$$
M = E - e\sin E
$$

Essa equação é transcendente: não existe fórmula fechada simples para isolar $E$.

---

## Reescrevendo como busca de raiz

Reorganizamos a equação de Kepler na forma $f(x) = 0$, com $x = E$, para aplicar métodos numéricos iterativos:

$$
f(x) = x - e\sin(x) - M = 0
$$

---

## A iteração de Newton-Raphson

A partir de um chute inicial $x_0$, traçamos a reta tangente à curva e avançamos para onde ela cruza o eixo horizontal:

$$
x_{n+1} = x_n - \frac{f(x_n)}{f'(x_n)}
$$

---

## Exemplo 1: órbita de Mercúrio

Mercúrio tem a maior excentricidade entre os planetas principais ($e = 0.206$). Para $M = 0.5\text{ rad}$:

$$
x - 0.206\sin(x) - 0.5 = 0
$$

---

## Exemplo 2: órbita de Marte

Com excentricidade moderada ($e = 0.093$) e anomalia média $M = 1.2\text{ rad}$:

$$
x - 0.093\sin(x) - 1.2 = 0
$$

---

## Exemplo 3: órbita da Terra

Quase circular ($e = 0.017$), a órbita terrestre converge em pouquíssimas iterações para $M = 2.0\text{ rad}$:

$$
x - 0.017\sin(x) - 2.0 = 0
$$

---

## Quando o método não converge

Nem toda equação admite solução real — por exemplo, um balanço de energia sem raiz no eixo real faz o método oscilar ou divergir:

$$
x^2 + 1 = 0
$$

---

## Síntese

- A equação de Kepler exige solução numérica por ser transcendente.
- Newton-Raphson converge rapidamente quando $f'(x) \neq 0$ perto da raiz.
- Em órbitas quase circulares ($e$ pequeno), usar $x_0 = M$ já é uma excelente aproximação inicial.
