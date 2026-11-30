# Determinante, Produto Matricial e Simplex em Astronomia

Clique com o botão direito em cada bloco matemático para verificar quais recursos novos aparecem no menu contextual.

---

## Determinante: casos que devem ativar

Forma com `\det` e matriz de rotação explícita no mesmo bloco:

$$
\det\left(
\begin{bmatrix}
\cos\theta & -\sin\theta \\
\sin\theta & \cos\theta
\end{bmatrix}
\right)
$$

Forma com `vmatrix`:

$$
\begin{vmatrix}
0 & -1 \\
1 & 0
\end{vmatrix}
$$

## Determinante: casos que não devem ativar

Sem matriz explícita no mesmo bloco:

$$
\det(A)
$$

Norma escrita com `Vmatrix`:

$$
\begin{Vmatrix}
x \\
y
\end{Vmatrix}
$$

---

## Produto matricial: caso que deve ativar

Duas matrizes numéricas explícitas separadas por `\times`, representando a composição de duas rotações de referencial:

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

## Produto matricial: casos que não devem ativar

Produto simbólico:

$$
A \times B
$$

Justaposição sem `\times`:

$$
\begin{bmatrix}
1 & 2 \\
3 & 4
\end{bmatrix}
\begin{bmatrix}
5 & 6 \\
7 & 8
\end{bmatrix}
$$

---

## Simplex: caso que deve ativar

Problema inteiro no mesmo bloco, com a alocação de duas noites de observação, restrições `\le` e não negatividade:

$$
\begin{aligned}
\max Z &= 3x_1 + 5x_2 \\
x_1 &\le 4 \\
2x_2 &\le 12 \\
3x_1 + 2x_2 &\le 18 \\
x_1, x_2 &\ge 0
\end{aligned}
$$

## Simplex: casos que não devem ativar no V1

Minimização do tempo de calibração:

$$
\begin{aligned}
\min Z &= 3x_1 + 5x_2 \\
x_1 &\le 4 \\
x_1, x_2 &\ge 0
\end{aligned}
$$

Restrição `\ge`:

$$
\begin{aligned}
\max Z &= 3x_1 + 5x_2 \\
x_1 + x_2 &\ge 6 \\
x_1, x_2 &\ge 0
\end{aligned}
$$

Problema repartido entre blocos separados também fica fora do V1 atual.
