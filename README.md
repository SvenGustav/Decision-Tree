# RiskTree

A decision tree builder for choices under uncertainty. You draw decisions, chance events and outcomes, fill in probabilities and payoffs, and RiskTree works out the Expected Monetary Value (EMV) of every branch and shows which choice is best. Everything runs in the browser. An AI assistant is optional and talks to a model on your own computer.

---

## Getting started

You need [Node.js](https://nodejs.org) 22.12 or later.

```bash
npm install
npm run dev
```

Open http://localhost:5173. The app starts with a small example tree.

```bash
npm test         # Engine, file loading and AI patch tests
npm run lint     # ESLint
npm run build    # Type-check and production build
npm run preview  # Serve the production build
```

---

## Features

### Decision tree editor
- Three node types: Decision (blue square), Chance (green circle), Terminal (orange hexagon)
- Draw branches by dragging between node handles. A branch that would close a loop is refused
- Double-click the canvas to add a Decision node at that position
- The Delete key removes the selected node or branch

### EMV
- Recalculated after every edit
- Terminals use their payoff, chance nodes the probability-weighted sum of their branches, decision nodes their best branch
- The optimal path from the root is highlighted: the best branch of each decision you would reach, and every branch of a chance event

### Probabilities
- The branches of a chance node have to sum to 100%. The node, the Properties panel and the Analysis window all warn when they do not, and one click scales them to 100%
- Bayesian update: enter how likely the evidence is under each outcome, and the branch probabilities become the posteriors. The priors are kept, so you can correct the likelihoods or go back

### Analysis
- **Risk profile**: the probability of every possible total payoff under the optimal strategy, and the cumulative distribution
- **Tornado chart**: which inputs move the EMV most. Payoffs vary by ±20% of their size, probabilities by ±20 percentage points
- **Sensitivity detail**: the EMV over a range you choose for one variable, with the exact value where the best decision changes, or a grid for two variables

When one probability is varied, the other branches of that chance node share what is left in their current proportions, so the node always adds up to the same total.

### Save and load
- Save writes the tree to a JSON file (`risktree-YYYY-MM-DD.json`) and Load reads one back. A file that is not a usable tree is refused with a message that says why
- The tree is also kept in the browser's localStorage

### AI assistant
The assistant can estimate probabilities, look for biases, explain the EMV, and build or change the tree. It needs [LM Studio](https://lmstudio.ai/):

1. Download a model in LM Studio and start its local server, with CORS enabled
2. In RiskTree click **AI**, then the settings icon
3. Enter the server URL (the default is `http://localhost:1234`) and press **Test**
4. Turn on **Structured Output** if your model supports it. The schema is sent along with each request; `risktree-structured-output.json` holds a copy for LM Studio's own settings

No API key is used or stored. Your tree and your messages go to the server URL in the settings and nowhere else. The assistant only proposes changes: nothing happens to the tree until you press **Apply to tree**.

---

## How it works

| Folder | What is in it |
|---|---|
| `src/engine` | The maths, without any user interface: EMV, risk profile, sensitivity, Bayesian update |
| `src/store` | The current tree (Zustand). Every change goes through the EMV engine |
| `src/services` | The connection to LM Studio, and the checks on what the model proposes |
| `src/utils` | Reading and writing tree files |
| `src/components` | Canvas, panels and charts (React Flow, Recharts, Lucide) |
| `tests` | Examples worked out by hand |

Built with React 19, TypeScript, Vite and Tailwind CSS.

---

## Known limits

- The best decision is the one with the highest EMV. There is no risk aversion or utility function.
- One tree is analysed at a time: the largest one on the canvas. Nodes that are not connected to it are left out, and the Analysis window says so.
- If probabilities do not sum to 100% the EMV is still shown, as the plain weighted sum, next to the warnings.
- A payoff of 0 does not vary in the sensitivity analysis, because its range is a percentage of its size.
- The layout is made for a desktop screen.
