# Newton-Raphson — Solução da Equação de Kepler

O método de Newton-Raphson encontra raízes de funções da forma **f(x) = 0**.
Em astronomia, ele é muito usado para resolver a equação de Kepler $M = E - e\sin E$,
que relaciona a anomalia média $M$ com a anomalia excêntrica $E$.
Ao clicar com o botão direito sobre uma equação desse tipo, o site oferece
o botão **🔍 Newton-Raphson**, abrindo um overlay interativo que mostra as iterações.

---

## Equações detectadas (clique com botão direito → 🔍 Newton-Raphson)

### Funções polinomiais

Ajustes polinomiais de curvas de luz e de calibração:

$$x^2 - 4 = 0$$

$$x^3 - 2x + 1 = 0$$

$$x^4 - 10x^2 + 9 = 0$$

$$2x^2 - 3x - 2 = 0$$

### Funções irracionais

Relações de escala entre raios e distâncias:

$$\sqrt{x} - 2 = 0$$

$$\sqrt{x + 3} - x = 0$$

$$x - \sqrt{x + 6} = 0$$

### Funções transcendentes

Equação de Kepler para diferentes excentricidades. Aqui $x$ representa a anomalia excêntrica $E$:

$$x - 0.206\sin(x) - 0.5 = 0$$

$$x - 0.093\sin(x) - 1.2 = 0$$

$$x - 0.049\sin(x) - 0.8 = 0$$

$$x - 0.017\sin(x) - 2.0 = 0$$

$$x - 0.007\sin(x) - 4.0 = 0$$

### Funções mistas

Correções que combinam termos exponenciais e trigonométricos:

$$x \cdot e^{-x} - 0.5 = 0$$

$$x^2 - \cos(x) = 0$$

$$\sin(x) - x^2 + 1 = 0$$

### Forma alternativa: f(x) = constante (rearranjo automático)

Fases e distâncias que aparecem como constantes no lado direito:

$$\sin(x) = 1$$

$$e^x = 5$$

$$\cos(x) = 0.5$$

$$x^2 = 3$$

---

## Casos especiais: o método informa o problema

### Sem raiz real

Um modelo de energia que não admite solução real:

$$x^2 + 1 = 0$$

### Raiz muito distante (divergência possível dependendo do x₀)

Um apontamento extremo, fora da faixa usual de observação:

$$\tan(x) - 100 = 0$$

---

## Equações que NÃO abrem Newton-Raphson

As equações abaixo não são da forma f(x) = 0 pura, e por isso usam
outros recursos do site (limite, gráfico, eliminação gaussiana, etc.):

### Limite

$$\lim_{x \to 0} \frac{\sin(x)}{x}$$

### Integral definida

$$\int_0^{\pi} \sin(x)\, dx$$

### Somatório

$$\sum_{k=1}^{n} k = \frac{n(n+1)}{2}$$

### EDO (Equação Diferencial Ordinária)

$$\frac{dy}{dx} = x^2 - y$$

### Sistema linear (Eliminação Gaussiana)

$$\begin{cases} 2x + y = 5 \\ x - y = 1 \end{cases}$$

### Gráfico 2D (curva sem = 0)

$$y = x^2 - 4$$

---

## Como funciona o overlay

Ao abrir o overlay Newton-Raphson:

1. O campo **f(x)** mostra a expressão detectada (editável).
2. O campo **x₀** mostra um ponto inicial automático (ajustável).
3. Clique **Aplicar** para recalcular com uma expressão diferente.
4. Use **◀ Anterior** / **Próximo ▶** para navegar pelas iterações.
5. Use **▶ Play** para ver as iterações em sequência animada.

A fórmula mostrada em cada passo:

$$x_{n+1} = x_n - \frac{f(x_n)}{f'(x_n)}$$

### Status de cada iteração

| Status | Significado |
|--------|-------------|
| ✓ Raiz encontrada | `\|f(x)\| < 10⁻⁸` — convergiu |
| ✖ Derivada zero | `f'(x) = 0` — método falha |
| ✖ Fora do domínio | `f(x)` indefinido (ex: `log(-1)`) |
| ⚠ Divergiu | `\|x_{n+1} - xₙ\| > 50` — raiz inexistente ou muito distante |
