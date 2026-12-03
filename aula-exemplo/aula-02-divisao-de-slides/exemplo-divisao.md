:::header
institution: Nuwell University
name: Equipe de Astronomia
title: Estrutura do Sistema Solar
:::

# Estrutura do Sistema Solar: um modelo em Python

O Sistema Solar pode ser organizado em três faixas: o Sol, os planetas e os pequenos corpos. A Programação Orientada a Objetos (POO) ajuda a modelar esses grupos com dados e regras.

![Imagem do Sol obtida pelo observatório solar (NASA)](sol.jpg)

*Figura de apoio: o Sol como fonte dominante de massa e energia antes dos exemplos em Python.*

---

## 1. O que é uma Classe?

Uma **classe** é um molde para representar um corpo celeste.

```python
class CorpoCeleste:
    pass

sol = CorpoCeleste()
print(type(sol).__name__)
```

---

## 2. Atributos (Características)

Atributos guardam dados do objeto, como nome e raio em quilômetros.

```python
class CorpoCeleste:
    def __init__(self, nome, raio_km):
        self.nome = nome
        self.raio_km = raio_km

terra = CorpoCeleste("Terra", 6371)
print(f"{terra.nome}: {terra.raio_km} km")
```

---

## 3. Métodos (Comportamentos)

Métodos encapsulam cálculos, como o período orbital pela 3ª lei de Kepler.

```python
class Planeta:
    def __init__(self, nome, a_ua):
        self.nome = nome
        self.a_ua = a_ua

    def periodo_anos(self):
        return self.a_ua ** 1.5

jupiter = Planeta("Júpiter", 5.203)
print(f"{jupiter.nome}: {jupiter.periodo_anos():.2f} anos")
```

---

## 4. Herança (Especialização)

Uma subclasse reaproveita atributos básicos e adiciona novas regras.

```python
class CorpoCeleste:
    def __init__(self, nome):
        self.nome = nome

class Planeta(CorpoCeleste):
    def __init__(self, nome, a_ua):
        super().__init__(nome)
        self.a_ua = a_ua

marte = Planeta("Marte", 1.524)
print(f"{marte.nome}: a = {marte.a_ua} UA")
```

---

## 5. Exemplo Final: Comparando Planetas

Comparando características compartilhadas entre corpos celestes com conjuntos (`set`):

```python
class Planeta:
    def __init__(self, nome, tags):
        self.nome = nome
        self.tags = set(tags)

    def em_comum(self, outro):
        return self.tags & outro.tags

jupiter = Planeta("Júpiter", ["gasoso", "anéis", "luas"])
saturno = Planeta("Saturno", ["gasoso", "anéis", "luas"])
print("Em comum:", sorted(jupiter.em_comum(saturno)))
```
