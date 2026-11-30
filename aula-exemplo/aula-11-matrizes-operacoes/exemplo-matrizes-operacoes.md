# Aula: Matrizes e Operações Matriciais em Astronomia
Objetivo: praticar visualização e manipulação de matrizes com dados de observação do céu, em vários casos (estilo bateria de testes).

---

# 1) Soma de Matrizes (contagens de fótons)
$$
A + B =
\begin{bmatrix}
1.0 & -0.6 & -0.5 \\
-0.6 & 1.0 & 0.9 \\
-0.5 & 0.9 & 1.0
\end{bmatrix}
+
\begin{bmatrix}
0.5 & 0.2 & 0.1 \\
0.2 & 0.5 & -0.3 \\
0.1 & -0.3 & 0.5
\end{bmatrix}
$$

--

# 2) Subtração de Matrizes (mapas de céu)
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

# 3) Multiplicação de Matrizes (mudança de coordenadas)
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

--

# 4) Produto por Escalar (calibração de brilho)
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

# 5) Matriz Identidade (referencial de observação)
$$
I_4 =
\begin{bmatrix}
1 & 0 & 0 & 0 \\
0 & 1 & 0 & 0 \\
0 & 0 & 1 & 0 \\
0 & 0 & 0 & 1
\end{bmatrix}
$$

--

# 6) Matriz Transposta (troca de eixos)
$$
A^T =
\begin{bmatrix}
1 & 2 & 3 \\
4 & 5 & 6
\end{bmatrix}^T
=
\begin{bmatrix}
1 & 4 \\
2 & 5 \\
3 & 6
\end{bmatrix}
$$

---

# 7) Determinante (vmatrix)
$$
\det(A) =
\begin{vmatrix}
4 & 0 & 0 & 0 \\
-2 & 3 & 0 & 0 \\
1 & -1 & -2 & 0 \\
5 & 2 & 4 & 1
\end{vmatrix}
= 4 \cdot 3 \cdot (-2) \cdot 1 = -24
$$

--

# 8) Norma com Vmatrix (distância angular)
$$
\|\vec{v}\| =
\begin{Vmatrix}
3 \\
-4
\end{Vmatrix}
= \sqrt{3^2 + (-4)^2} = 5
$$

---

# 9) Sistema Linear (Ax=b) — correções de apontamento
$$
\begin{pmatrix}
5 & -2 & 1 \\
0 & 3 & -4 \\
-1 & 2 & 6
\end{pmatrix}
\begin{pmatrix}
2 \\
-1 \\
3
\end{pmatrix}
=
\begin{pmatrix}
15 \\
-15 \\
14
\end{pmatrix}
$$

--

# 10) Eliminação Gaussiana (elementos de uma órbita)
$$
\begin{bmatrix}
2 & 1 & -1 \\
-3 & -1 & 2 \\
-2 & 1 & 2
\end{bmatrix}
\xrightarrow{L_2 + 1.5L_1}
\begin{bmatrix}
2 & 1 & -1 \\
0 & 0.5 & 0.5 \\
-2 & 1 & 2
\end{bmatrix}
\xrightarrow{L_3 + L_1}
\begin{bmatrix}
2 & 1 & -1 \\
0 & 0.5 & 0.5 \\
0 & 2 & 1
\end{bmatrix}
$$

---

# 11) Matriz Inversa (calibração de instrumento)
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

--

# 12) Traço de Matriz (invariante de transformação)
$$
\mathrm{Tr}\left(
\begin{bmatrix}
4 & -1 & 2 \\
0 & 5 & 8 \\
1 & -2 & -3
\end{bmatrix}
\right)
= 4 + 5 + (-3) = 6
$$

---

# 13) Matriz Simétrica (covariância de medidas)
$$
S =
\begin{bmatrix}
2 & -1 & 3 \\
-1 & 4 & 0 \\
3 & 0 & 5
\end{bmatrix}
\quad\Rightarrow\quad S^T = S
$$

--

# 14) Matriz Antissimétrica (rotação infinitesimal)
$$
K =
\begin{bmatrix}
0 & 2 & -1 \\
-2 & 0 & 4 \\
1 & -4 & 0
\end{bmatrix}
\quad\Rightarrow\quad K^T = -K
$$

---

# 15) Produto Interno (projeção de vetores de observação)
$$
\vec{v}\cdot\vec{w} =
\begin{bmatrix}
4.2 & -2.1 & 0.8
\end{bmatrix}
\begin{bmatrix}
1.5 \\
-0.5 \\
3.2
\end{bmatrix}
= 9.91
$$

--

# 16) Produto Externo (mapa de projeção)
$$
\vec{u}\otimes\vec{v} =
\begin{bmatrix}
1 \\
2 \\
3
\end{bmatrix}
\begin{bmatrix}
-1 & 0 & 2
\end{bmatrix}
=
\begin{bmatrix}
-1 & 0 & 2 \\
-2 & 0 & 4 \\
-3 & 0 & 6
\end{bmatrix}
$$

---

# 17) Produto Hadamard (máscara de pixels do detector)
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

--

# 18) Rotação 2D (mudança de referencial celeste)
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

# 19) Permutação de Linhas (reordenação de canais)
$$
P\cdot A =
\begin{bmatrix}
0 & 1 & 0 \\
1 & 0 & 0 \\
0 & 0 & 1
\end{bmatrix}
\begin{bmatrix}
1 & 2 \\
3 & 4 \\
5 & 6
\end{bmatrix}
=
\begin{bmatrix}
3 & 4 \\
1 & 2 \\
5 & 6
\end{bmatrix}
$$

--

# 20) Autovalor e Autovetor (eixos principais de uma órbita)
$$
A\vec{v} =
\begin{bmatrix}
2 & 1 \\
1 & 2
\end{bmatrix}
\begin{bmatrix}
1 \\
1
\end{bmatrix}
=
3
\begin{bmatrix}
1 \\
1
\end{bmatrix}
= \lambda\vec{v}
$$

---

# 21) Matriz de Covariância (erros de medição de estrelas)
$$
\Sigma =
\begin{bmatrix}
1.00 & 0.85 & -0.52 \\
0.85 & 1.00 & 0.20 \\
-0.52 & 0.20 & 1.00
\end{bmatrix}
$$

--

# 22) Matriz Jacobiana (propagação de órbita)
$$
J =
\begin{bmatrix}
2.5 & -1.0 & 0.0 \\
1.0 & 3.2 & 2.1 \\
0.0 & 4.5 & 1.0
\end{bmatrix}
$$

---

# 23) Cadeia de Markov (estados de qualidade do céu)
$$
T =
\begin{bmatrix}
0.8 & 0.2 & 0.0 \\
0.3 & 0.5 & 0.2 \\
0.1 & 0.1 & 0.8
\end{bmatrix}
$$

--

# 24) Matriz Nilpotente (operador de deslocamento)
$$
N =
\begin{bmatrix}
0 & 1 & 0 \\
0 & 0 & 1 \\
0 & 0 & 0
\end{bmatrix},
\qquad
N^2 =
\begin{bmatrix}
0 & 0 & 1 \\
0 & 0 & 0 \\
0 & 0 & 0
\end{bmatrix}
$$

---

# Desafio Final
Escolha 3 exemplos acima e responda:

1. Qual operação matricial está sendo aplicada aos dados astronômicos?
2. A matriz envolvida é quadrada? Sim ou não?
3. Existe interpretação geométrica direta (rotação, projeção, mudança de referencial, etc.)?
