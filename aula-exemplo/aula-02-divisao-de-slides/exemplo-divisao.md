:::header
institution: Nuwell University
name: Equipe de Astronomia
title: Estrutura do Sistema Solar
:::

# Estrutura do Sistema Solar: um modelo em Python

O Sistema Solar pode ser organizado em três faixas: o Sol, os planetas e os pequenos corpos (asteroides, cometas e satélites). A Programação Orientada a Objetos (POO) ajuda a modelar esses grupos com dados e regras. Aqui vamos usar **corpos celestes**, **órbitas** e **características** para ilustrar os conceitos.

![Imagem do Sol obtida pelo observatório solar (NASA)](sol.jpg)

*Figura de apoio: use esta imagem para introduzir o Sol como fonte dominante de massa e energia antes dos exemplos em Python.*

---

## 1. O que é uma Classe?

Uma **classe** é um molde para representar um tipo de entidade, por exemplo um corpo celeste.

```python
class CorpoCeleste:
    pass

# Instanciando um objeto
sol = CorpoCeleste()
```

---

## 2. Atributos (Características)

Em astronomia, atributos podem ser nome, categoria e raio. A unidade de raio precisa ser registrada junto com o valor.

```python
class CorpoCeleste:
    def __init__(self, nome, categoria, raio_km):
        self.nome = nome
        self.categoria = categoria
        self.raio_km = raio_km

terra = CorpoCeleste(
    "Terra",
    "planeta rochoso",
    6371
)

print(f"{terra.nome} ({terra.categoria}) — raio {terra.raio_km} km")
```

---

## 3. Métodos (Comportamentos)

Métodos podem encapsular operações úteis para a análise, como estimar o período orbital pela terceira lei de Kepler.

```python
class Planeta:
    def __init__(self, nome, categoria, a_ua):
        self.nome = nome
        self.categoria = categoria
        self.a_ua = a_ua

    def periodo_kepler(self):
        return self.a_ua ** 1.5

    def resumo(self):
        return f"{self.nome}: {self.periodo_kepler():.2f} anos para uma volta completa"

jupiter = Planeta("Júpiter", "gigante gasoso", 5.203)
print(jupiter.resumo())
print(round(jupiter.periodo_kepler(), 2))
```

---

## 4. Herança (Especialização de Corpos)

Podemos derivar classes específicas para grupos com regras próprias, sem repetir os atributos básicos.

```python
class CorpoCeleste:
    def __init__(self, nome, categoria):
        self.nome = nome
        self.categoria = categoria

class Planeta(CorpoCeleste):
    def __init__(self, nome, categoria, a_ua, excentricidade):
        super().__init__(nome, categoria)
        self.a_ua = a_ua
        self.excentricidade = excentricidade

    def descrever_orbita(self):
        return f"{self.nome}: a = {self.a_ua} UA, e = {self.excentricidade}."

marte = Planeta("Marte", "planeta rochoso", 1.524, 0.093)
print(marte.descrever_orbita())
```

---

## 5. Exemplo Final Completo

Consolidando classes para comparar características entre corpos celestes:

```python
class CorpoCeleste:
    def __init__(self, nome, categoria, caracteristicas):
        self.nome = nome
        self.categoria = categoria
        self.caracteristicas = set(caracteristicas)

    def caracteristicas_comuns(self, outro_corpo):
        return self.caracteristicas.intersection(outro_corpo.caracteristicas)

class Planeta(CorpoCeleste):
    def __init__(self, nome, caracteristicas, a_ua):
        super().__init__(nome, "planeta", caracteristicas)
        self.a_ua = a_ua

marte = Planeta("Marte", ["superfície sólida", "atmosfera fina", "satélites"], 1.524)
jupiter = Planeta("Júpiter", ["atmosfera espessa", "anéis", "satélites"], 5.203)
saturno = Planeta("Saturno", ["atmosfera espessa", "anéis", "satélites"], 9.537)

for corpo in [marte, jupiter, saturno]:
    print(f"{corpo.nome} ({corpo.categoria}) -> {len(corpo.caracteristicas)} características")

print("\nCaracterísticas compartilhadas entre Júpiter e Saturno:")
print(jupiter.caracteristicas_comuns(saturno))
```
