# Rotações, Determinantes e Alocação de Telescópios

Três ferramentas de álgebra linear e otimização aplicadas à astronomia observacional.

---

## Conservação de área no plano celeste

Uma rotação do campo de visão não distorce a área aparente de uma galáxia porque seu determinante é igual a $1$:

$$
\det\left(
\begin{bmatrix}
\cos\theta & -\sin\theta \\
\sin\theta & \cos\theta
\end{bmatrix}
\right)
$$

---

## Determinante de uma rotação de 90°

No caso particular de uma rotação de $90^\circ$ no plano do detector, o determinante mantém o sinal positivo (orientação preservada):

$$
\begin{vmatrix}
0 & -1 \\
1 & 0
\end{vmatrix}
$$

---

## Composição de transformações de referencial

Aplicar duas transformações lineares sucessivas sobre um catálogo de estrelas equivale ao produto de suas matrizes:

$$
\begin{bmatrix}
1 & 2 \\
3 & 4
\end{bmatrix}
\times
\begin{bmatrix}
5 & 6 \\
7 & 8
\end{bmatrix}
$$

---

## Planejamento de noites de observação

Um observatório precisa dividir horas entre dois projetos: espectroscopia ($x_1$) e fotometria ($x_2$), respeitando limites de tempo de céu e calibração.

---

## Modelo de otimização linear (Simplex)

Queremos maximizar o retorno científico $Z$ sujeito às restrições operacionais da noite:

$$
\begin{aligned}
\max Z &= 3x_1 + 5x_2 \\
x_1 &\le 4 \\
2x_2 &\le 12 \\
3x_1 + 2x_2 &\le 18 \\
x_1, x_2 &\ge 0
\end{aligned}
$$

---

## Síntese

- **Determinante:** mede se uma mudança de coordenadas preserva área e orientação.
- **Produto matricial:** compõe rotações e projeções em uma única transformação.
- **Simplex:** aloca recursos escassos de observatório de forma ótima.
