# Exemplos de EDOs em Astronomia

Este arquivo contém várias equações diferenciais ordinárias (EDOs) que aparecem em modelos de movimento orbital, pêndulos, oscilações estelares e decaimento de massa, para testar detecção e plot.

## EDOs de 1ª ordem — velocidade, massa e temperatura

$$
\dfrac{dv}{dt} = -0.6v
$$

$$
\dfrac{dv}{dt} = \sin(t) - 0.3v
$$

$$
\dfrac{dm}{dt} = -0.02m
$$

$$
\dfrac{dT}{dt} = -0.6T
$$

$$
\dfrac{dr}{dt} = t^2 - r
$$

$$
\dfrac{dv}{dt} = v\cos(t)
$$

$$
\dfrac{dm}{dt} = 1 - m^2
$$

$$
\dfrac{dT}{dt} = e^{-t} - T
$$

$$
\dfrac{dy}{dt} = \dfrac{t+1}{y^2+1}
$$

$$
\dfrac{dy}{dt} = y - t^3
$$

$$
\dfrac{dy}{dt} = y(2-y) - 0.2
$$

$$
x' = -0.4x + \cos(t)
$$

## EDOs de 2ª ordem — oscilações e órbitas

$$
\dfrac{d^2\theta}{dt^2} = -\theta
$$

$$
\dfrac{d^2\theta}{dt^2} = -0.35\dfrac{d\theta}{dt} - \theta
$$

$$
y'' = -2y' - 4y
$$

$$
y'' = -0.15y' - 2.5y
$$

$$
y'' = -0.4y' - y + \sin(t)
$$

$$
y'' = -0.5y' - 0.8y + \cos(2t)
$$

$$
y'' = -3y' - y
$$

$$
y'' = -0.2y' - 1.6y + 0.5
$$

$$
y'' = -0.7y' - 2.2y + e^{-t}
$$

$$
y'' = -0.5y' - y^3
$$

$$
\dfrac{d^2 r}{dt^2} = -0.25\dfrac{dr}{dt} - 1.4r
$$

$$
r'' = -0.4r - 0.2r'
$$

## Notação alternativa útil para o parser

$$
\frac{dy}{dt} = y - t
$$

$$
\frac{d^2y}{dt^2} + 0.5\frac{dy}{dt} + y = 0
$$

$$
\dot{y} = -0.2y + \sin(t)
$$

---

## Integrais e limites em problemas de observação

### Integrais em formato compatível com o plotter

Áreas de seções de um detector e fluxo acumulado:

$$
\int sin(x)dx
$$

$$
\int x^3 - 2x + 1 dx
$$

$$
\int_{0}^{2*pi} cos(x)^2dx
$$

$$
\int_{-2}^{2} exp(-x^2)dx
$$

$$
\int_{-4}^{4}\frac{dx}{1 + x^2}
$$

### Limites para testar overlay e plot da expressão interna

Razões entre distâncias e correções de apontamento:

$$
\lim_{x\to 0}\frac{\sin x}{x}
$$

$$
\lim_{x\to 2}\frac{x^2-4}{x-2}
$$

$$
\lim_{x\to \infty}\frac{\ln x}{x}
$$

$$
\lim_{x\to 2}\frac{1}{(x-2)^2}
$$

$$
\lim_{x\to 0^-}\frac{|x|}{x}
$$
