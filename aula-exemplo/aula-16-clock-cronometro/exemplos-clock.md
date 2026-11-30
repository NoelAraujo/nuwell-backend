# Aula: Contagem para um Eclipse

## O que é uma efeméride?

Efeméride é a previsão de posições e eventos celestes ao longo do tempo.
Ela aparece no planejamento de observações, na programação de telescópios e na comparação entre períodos orbitais.
Medir intervalos com precisão é parte essencial desse trabalho.

:::quiz
Qual grandeza mede o tempo necessário para um corpo completar uma volta em sua órbita?
- [ ] Raio médio
- [x] Período orbital
- [ ] Excentricidade
- [ ] Inclinação
:::

---

## Contagem regressiva para o eclipse

Um eclipse fictício está previsto para daqui a 8 minutos.
Antes de observar, converta o intervalo em horas, minutos e segundos e prepare o cronômetro.

```python
def preparar_contagem(minutos):
    segundos = minutos * 60
    horas = segundos // 3600
    minutos_restantes = (segundos % 3600) // 60
    segundos_restantes = segundos % 60
    return horas, minutos_restantes, segundos_restantes

print(preparar_contagem(8))
```

---

:::clock
duration: 8
title: Organize o equipamento e aguarde a contagem para o eclipse fictício.
:::

---

## Período orbital da ISS

A Estação Espacial Internacional completa uma volta em cerca de 90 minutos, em uma órbita baixa.
O período pode ser estimado a partir do semieixo maior e do parâmetro gravitacional da Terra.

```python
import math

def periodo_orbital(a_km, mu):
    return 2 * math.pi * math.sqrt(a_km ** 3 / mu)

a_iss = 6771
mu_terra = 398600
segundos = periodo_orbital(a_iss, mu_terra)
print("Período da ISS:", round(segundos / 60, 1), "minutos")
```

---

:::clock mode=activity
duration: 12
title: Calcule o período da ISS e compare com o valor aproximado de 90 minutos.
kicker: exercício individual
note: Use a = 6771 km e mu = 398600 km³/s². Converta o resultado para minutos.
bullets:
- Implemente `periodo_orbital`.
- Confira as unidades de `a` e de `mu`.
- Explique a diferença entre o valor calculado e o valor aproximado.
:::

---

## Comparação de períodos

:::table Períodos orbitais de referência
| Corpo      | Semieixo maior | Período orbital |
| ---------- | -------------- | --------------- |
| ISS        | 6 771 km       | 92,7 min        |
| Lua        | 384 400 km     | 27,3 dias       |
| Terra      | 1,000 UA       | 365,25 dias     |
| Júpiter    | 5,203 UA       | 11,86 anos      |
:::

---

:::quiz
Qual corpo da tabela tem o maior período orbital?
- [ ] ISS
- [ ] Lua
- [ ] Terra
- [x] Júpiter
:::

---

:::clock mode=break
duration: 5
title: Retorno previsto às 10:30.
note: Pausa rápida — aproveite para observar o céu.
:::

---

## Conversão de unidades de tempo

Ao comparar observações, é comum converter minutos em horas ou dias.
O código abaixo faz a conversão e destaca o resto da divisão.

```python
def minutos_para_horas(minutos):
    horas = minutos // 60
    resto = minutos % 60
    return horas, resto

for valor in [8, 90, 92.7, 1440]:
    print(valor, "min ->", minutos_para_horas(valor))
```

---

:::clock mode=activity
duration: 15
title: Converta os períodos da tabela para a mesma unidade e ordene-os.
kicker: atividade guiada
bullets:
- Converta todos os períodos para dias.
- Ordene do menor para o maior.
- Explique por que a ISS tem o menor período.
:::

---

:::open-response
Compare o período orbital da ISS com o da Lua. Por que a diferença é tão grande, mesmo os dois orbitando a Terra?
:::
