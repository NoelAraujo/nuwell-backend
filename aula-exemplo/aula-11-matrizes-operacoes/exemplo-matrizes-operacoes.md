# Matrizes na Astronomia Observacional

Como a álgebra linear organiza imagens de telescópio, mudanças de referencial e incertezas de medição.

---

## Calibração de brilho por escalar

Cada pixel de uma câmera CCD registra contagens de fótons. Multiplicar a matriz por um fator de ganho calibra o brilho do quadro:

$$
3A = 3
\begin{bmatrix}
-2 & 1 & 0 \\
4 & -1 & 3
\end{bmatrix}
=
\begin{bmatrix}
-6 & 3 & 0 \\
12 & -3 & 9
\end{bmatrix}
$$

---

## Subtração do fundo do céu

Para isolar o brilho real de uma estrela, subtraímos o mapa de fundo do céu $B$ da exposição original $A$:

$$
A - B =
\begin{bmatrix}
4 & 1 & -2 \\
0 & 3 & 5 \\
7 & -1 & 2
\end{bmatrix}
-
\begin{bmatrix}
1 & -2 & 0 \\
3 & 1 & 1 \\
-4 & 2 & -3
\end{bmatrix}
$$

---

## Máscara de pixels defeituosos

O produto de Hadamard (elemento a elemento) aplica uma máscara de pesos sobre o detector:

$$
A \circ B =
\begin{bmatrix}
1 & 2 \\
3 & 4
\end{bmatrix}
\circ
\begin{bmatrix}
-1 & 0 \\
2 & -2
\end{bmatrix}
=
\begin{bmatrix}
-1 & 0 \\
6 & -8
\end{bmatrix}
$$

---

## Rotação no plano celeste

Ao girar a câmera ou trocar o referencial do céu em $90^\circ$, as coordenadas se transformam pela matriz de rotação:

$$
R_{90^\circ} =
\begin{bmatrix}
\cos(90^\circ) & -\sin(90^\circ) \\
\sin(90^\circ) & \cos(90^\circ)
\end{bmatrix}
=
\begin{bmatrix}
0 & -1 \\
1 & 0
\end{bmatrix}
$$

---

## Mudança de coordenadas

A multiplicação matricial combina projeções entre sistemas de referência (por exemplo, horizontal para equatorial):

$$
A \times B =
\begin{bmatrix}
1 & 2 \\
3 & 4 \\
5 & 6
\end{bmatrix}
\begin{bmatrix}
-1 & 0 & 2 \\
1 & 3 & -2
\end{bmatrix}
=
\begin{bmatrix}
1 & 6 & -2 \\
1 & 12 & -2 \\
1 & 18 & -2
\end{bmatrix}
$$

---

## Matriz inversa e calibração reversa

Se uma matriz $M$ distorce um instrumento, sua inversa $M^{-1}$ recupera o sinal original:

$$
\begin{bmatrix}
4 & 7 \\
2 & 6
\end{bmatrix}
\begin{bmatrix}
0.6 & -0.7 \\
-0.2 & 0.4
\end{bmatrix}
=
\begin{bmatrix}
1 & 0 \\
0 & 1
\end{bmatrix}
$$

---

## Covariância em medidas astrométricas

Erros em ascensão reta, declinação e paralaxe raramente são independentes; a matriz simétrica $\Sigma$ registra essas correlações:

$$
\Sigma =
\begin{bmatrix}
1.00 & 0.85 & -0.52 \\
0.85 & 1.00 & 0.20 \\
-0.52 & 0.20 & 1.00
\end{bmatrix}
$$

---

## Síntese

- **Soma e escalar:** calibração de ganho e remoção do fundo do céu.
- **Multiplicação e rotação:** mudança de referencial e alinhamento de campos estelares.
- **Inversa e covariância:** correção instrumental e análise de incertezas.
