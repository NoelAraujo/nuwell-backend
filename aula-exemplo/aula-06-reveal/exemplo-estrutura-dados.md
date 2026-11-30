# Aula: Ciclo de Vida das Estrelas
Nesta aula, cada tópico tem:
- slide principal com o conceito;
- subslide vertical com implementação em código.

---

# Sequência de fases (lista)
**Conceito:** estrutura sequencial com acesso por índice em tempo constante ($O(1)$).

- Ideal para percorrer as fases em ordem.
- Inserção/remoção no meio costuma custar $O(n)$.

--

## Código: Fases em Python
```python
fases = ["nebulosa", "protoestrela", "sequência principal", "gigante vermelha", "anã branca"]

print("Primeira fase:", fases[0])

# Atualização por índice
fases[3] = "supergigante vermelha"

# Inserção no fim
fases.append("nebulosa planetária")

massas = [0.8, 1.0, 1.4, 3.0, 8.0]
media = sum(massas) / len(massas)
print("Massa média da amostra:", round(media, 2), "massas solares")
```

--

:::quiz
Ao guardar as fases de uma estrela em uma lista (array), qual operação tipicamente tem custo $O(1)$?
- [x] Acesso por índice
- [ ] Inserção no início
- [ ] Remoção no meio
:::

---

# Camadas de fusão (pilha)
**Conceito:** política LIFO (Last In, First Out).

- A última camada inserida é a primeira a sair.
- Operações principais: `push`, `pop`, `top`.

--

## Código: Pilha de camadas em Python
```python
camadas = []

# push
camadas.append("hidrogênio")
camadas.append("hélio")
camadas.append("carbono")

print("Camada atual:", camadas[-1])

# pop
removida = camadas.pop()
print("Removida:", removida)
print("Camadas restantes:", camadas)
```

--

:::quiz
Em uma pilha de camadas de fusão, qual camada sai primeiro?
- [ ] A primeira que entrou
- [x] A última que entrou
- [ ] A camada do meio
:::

---

# Fila de observação (FIFO)
**Conceito:** política FIFO (First In, First Out).

- O primeiro alvo a entrar é o primeiro a ser observado.
- Muito usada em filas de agendamento de telescópios.

--

## Código: Fila com deque
```python
from collections import deque

fila = deque()

# enqueue
fila.append("alvo_1")
fila.append("alvo_2")
fila.append("alvo_3")

# dequeue
observado = fila.popleft()

print("Observado:", observado)
print("Próximo da fila:", fila[0])
print("Fila atual:", list(fila))
```

--

:::quiz
Qual estrutura segue a política FIFO em uma fila de observação?
- [ ] Pilha
- [x] Fila
- [ ] Árvore binária
:::
