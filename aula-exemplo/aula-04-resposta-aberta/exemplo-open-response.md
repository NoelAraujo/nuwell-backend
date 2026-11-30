:::open-response
Tamanho aparente da Lua — a ilusão do horizonte.

Observe o esquema e, no papel, desenhe as linhas de visada para a Lua no horizonte e para a Lua alta no céu.
Depois, envie **uma foto da sua resolução** com a comparação dos tamanhos angulares.

```tikz
\begin{tikzpicture}[scale=1.0]
  % Linha do horizonte
  \fill[gray!30] (-0.9,-0.25) rectangle (7.6,-0.05);
  \draw[thick] (-0.9,-0.05) -- (7.6,-0.05);

  % Observador
  \draw[fill=gray!10, thick] (0.2,0.2) circle (0.22);
  \node at (0.2,0.65) {observador};

  % Lua no horizonte
  \draw[fill=gray!25, thick] (5.8,0.55) circle (0.55);

  % Lua alta no céu
  \draw[fill=gray!25, thick] (3.0,3.3) circle (0.55);

  % Linhas de visada
  \draw[->, very thick] (0.45,0.2) -- (5.22,0.5);
  \draw[->, very thick] (0.45,0.2) -- (2.55,3.05);

  % Rótulos
  \node[right] at (6.0,0.55) {Lua no horizonte};
  \node[right] at (3.2,3.3) {Lua alta};
  \node at (3.0,-0.5) {Mesma Lua, duas direções de visada};
\end{tikzpicture}
```
:::

---

:::open-response
Considere a tabela de tamanhos e distâncias de três astros vistos da Terra.

| Objeto | Distância média (km) | Diâmetro real (km) | Diâmetro angular aproximado |
|---|---:|---:|---:|
| Lua | 384 400 | 3 474 | 0,52° |
| Sol | 149 600 000 | 1 392 000 | 0,53° |
| Júpiter | 628 700 000 | 139 820 | 0,013° |

Explique, em texto aberto, por que o Sol e a Lua parecem ter tamanhos semelhantes no céu, apesar da enorme diferença de diâmetro real.
Na resposta, inclua o critério usado e, se fizer contas no papel, envie **foto da resolução**.
:::

---

:::open-response
Para estimar o tamanho angular de um astro, use as relações:

$$
\theta = \frac{D}{d}
$$

$$
\theta_{\text{rad}} \approx \frac{D}{d}
$$

$$
d = \frac{D}{\theta}
$$

Derive a expressão final de $d$ em função de $D$ e $\theta$, lembrando que $\theta$ deve estar em radianos.
Você pode responder de duas formas:
- enviar **a expressão final** no campo de texto; ou
- enviar **foto da derivação no papel**.
:::

---

:::open-response
Órbita elíptica: observe o esquema e escreva a expressão da velocidade orbital em um ponto qualquer da trajetória.

```tikz
\begin{tikzpicture}[scale=1.0]
  % Elipse da órbita
  \draw[fill=gray!8, thick] (0,0) ellipse (4.8 and 1.5);

  % Sol no foco
  \fill[gray!60] (1.9,0) circle (0.18);
  \node[below] at (1.9,-0.2) {Sol};

  % Planeta em um ponto da órbita
  \fill (2.6,0.95) circle (0.09);
  \draw[->, thick] (1.9,0) -- (2.6,0.95);
  \node[right] at (2.65,1.0) {$r$};

  % Semieixo maior
  \draw[<->] (-4.8,-2.0) -- (4.8,-2.0);
  \node at (0,-2.3) {$2a$};

  \node at (0,1.9) {Órbita elíptica com o Sol em um dos focos};
\end{tikzpicture}
```

Use a relação $v^2 = GM\left(\dfrac{2}{r} - \dfrac{1}{a}\right)$ e informe **em que ponto da órbita a velocidade é máxima**.
Se preferir, envie foto da conta no caderno.
:::

---

:::open-response
Terceira lei de Kepler para os planetas do Sistema Solar.

$$
T^2 = a^3
$$

Com $T$ em anos e $a$ em unidades astronômicas, mostre no papel como o semieixo maior influencia o período.
Conclua: se $a$ dobra, $T$ aumenta, diminui ou permanece igual? Em qual fator?

Responda com:
- **foto da sua resolução**, ou
- **frase curta com o resultado final** (incluindo o fator).
:::
