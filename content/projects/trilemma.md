+++
title = "Pick Two: Soundness, Depth, and Contraction in Learned Hamilton–Jacobi Safety Values"
author = ["Sebastian Theiler"]
date = 2026-12-01
layout = "paper"
lastmod = 2026-12-02T10:52:01-06:00
tags = ["safety", "reachability", "reinforcement-learning", "paper"]
draft = false
weight = -2
math = true
affiliation = "Washington University in St. Louis"

[[authors]]
name = "Sebastian Theiler"

[[authors]]
name = "Yiannis Kantaros"

[[links]]
name = "arXiv"
icon = "arxiv"
url = ""

[[links]]
name = "Code"
icon = "code"
url = ""
+++

Learned Hamilton--Jacobi (HJ) safety values are increasingly used as safety filters in reinforcement learning. Temporal-difference methods require a contraction, so the safety backup is discounted. However, methods using a discount incur a cost, such as falsely certifying states that fail in the distant future or being zero on the entire safe set and thus lacking a gradient to steer a safety filter. We show that this trade-off is forced. Most discounted safety values are least solutions of the same inequality, the discounted safety Bellman inequality, and differ only in a running payoff. We interpret this payoff through an optimal stopping problem and show that its sign determines whether the safety value is sound, complete, or flat. Further, we show that for any value that is the fixed point of a stationary \\(\gamma\\)-contraction, two states whose trajectories have identical safety margins for \\(T\\) steps can be separated by more than \\(\delta\\) only if \\(T \ln(1/\gamma) < \ln(R/\delta)\\), where \\(R\\) bounds the range of the values. This leads us to a trilemma: a value can have at most two of soundness on every system, depth on the safe set, and a stationary contractive backup. We interpret existing methods through the trilemma by identifying the property each gives up or the hypothesis it drops.
