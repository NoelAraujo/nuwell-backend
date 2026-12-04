# Equações Diferenciais e Cálculo em Astrofísica

Como taxas de variação, oscilações, integrais e limites descrevem a evolução de estrelas, órbitas e instrumentos.

---

## Decaimento radioativo em meteoritos

Isótopos radioativos em meteoritos perdem massa proporcionalmente à quantidade restante — base da datação do Sistema Solar:

$$
\dfrac{dm}{dt} = -0.02m
$$

---

## Resfriamento de uma anã branca

Sem fusão nuclear no núcleo, a temperatura superficial cai de forma exponencial ao irradiar energia para o espaço:

$$
\dfrac{dT}{dt} = -0.6T
$$

---

## Arrasto atmosférico em órbita baixa

Satélites na termosfera sofrem frenagem proporcional à velocidade, reduzindo lentamente sua altitude:

$$
\dfrac{dv}{dt} = -0.6v
$$

---

## Libração lunar e pequenas oscilações

Um corpo em equilíbrio gravitacional sujeito a torque restaurador oscila como um pêndulo harmônico simples:

$$
\dfrac{d^2\theta}{dt^2} = -\theta
$$

---

## Pulsação radial de uma estrela Cefeida

O raio de uma estrela pulsante oscila com amortecimento viscoso em torno do raio de equilíbrio:

$$
\dfrac{d^2 r}{dt^2} = -0.25\dfrac{dr}{dt} - 1.4r
$$

---

## Fluxo acumulado em uma linha espectral

O perfil gaussiano de uma linha de emissão estelar tem sua energia total dada pela integral do fluxo:

$$
\int_{-2}^{2} \exp(-x^2)\,dx
$$

---

## Aproximação de pequenos ângulos na paralaxe

Como a paralaxe estelar é minúscula, usamos o limite fundamental que garante $\sin x \approx x$ em radianos:

$$
\lim_{x\to 0}\frac{\sin x}{x}
$$

---

## Síntese

- **EDOs de 1ª ordem:** decaimento, resfriamento e arrasto.
- **EDOs de 2ª ordem:** oscilações orbitais e pulsações estelares.
- **Integrais e limites:** fluxo espectral e aproximações angulares.
