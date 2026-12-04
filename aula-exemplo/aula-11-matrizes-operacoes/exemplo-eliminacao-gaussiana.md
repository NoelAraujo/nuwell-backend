# Eliminação Gaussiana no Ajuste de Órbitas

Como resolver sistemas lineares para refinar o apontamento de telescópios e os parâmetros orbitais de um asteroide.

---

## Por que surgem sistemas lineares?

Quando medimos um corpo celeste em várias noites, pequenas diferenças entre a posição prevista e a observada geram equações acopladas nas correções $(\Delta x, \Delta y, \Delta z)$.

Resolver o sistema encontra o ajuste simultâneo de todos os parâmetros.

---

## Correção de apontamento em dois eixos

Um telescópio apresenta pequenos desvios em azimute ($x$) e altura ($y$), modelados por duas estrelas de referência:

$$
\begin{aligned}
2x + y &= 5 \\
x - y &= 1
\end{aligned}
$$

---

## Calibração astrométrica em 3D

Com três observações independentes, montamos a matriz aumentada para determinar as três componentes do deslocamento orbital:

$$
\left[
\begin{array}{ccc|c}
1 & 1 & 1 & 6 \\
2 & -1 & 1 & 3 \\
1 & 2 & -1 & 3
\end{array}
\right]
$$

---

## Pesos fracionários nas observações

Noites com melhor qualidade de céu recebem maior peso no ajuste, originando coeficientes fracionários:

$$
\begin{aligned}
\frac{1}{2}x + y &= 3 \\
x - y &= 1
\end{aligned}
$$

---

## Pivoteamento e substituição regressiva

Em ajustes maiores, a eliminação escalona a matriz aumentada e recupera as correções de baixo para cima:

$$
\left[
\begin{array}{ccc|c}
2 & 1 & -1 & 8 \\
-3 & -1 & 2 & -11 \\
-2 & 1 & 2 & -3
\end{array}
\right]
$$

---

## Síntese

- A eliminação gaussiana transforma um sistema acoplado em forma triangular.
- O pivoteamento parcial evita divisão por valores muito pequenos e melhora a estabilidade numérica.
