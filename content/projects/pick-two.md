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
cover = "/projects/pick-two/cover.png"
aliases = ["/projects/trilemma/"]
affiliation = "Washington University in St. Louis"

[[authors]]
name = "Sebastian Theiler"

[[authors]]
name = "Yiannis Kantaros"

[[links]]
name = "arXiv"
icon = "arxiv"
url = "https://arxiv.org/abs/2612.35355"

[[links]]
name = "Code"
icon = "code"
url = "https://github.com/sebtheiler/pick-two"

[[media]]
src = "/projects/pick-two/cover.png"
size = "wide"
+++

Learned Hamilton--Jacobi (HJ) safety values are increasingly used as safety filters for autonomous systems. To learn these safety values via temporal differences, the safety backup is discounted. We show that discounting these backups forces a trade-off between falsely certifying states that fail in the distant future and being zero on every certified state, thus lacking a gradient to steer a safety filter. Further, we represent most safety values as the least solutions of the same inequality, the discounted safety Bellman inequality, and show they differ only in a running payoff. This payoff is collected in an optimal stopping problem when the episode ends before inspection, and its sign gives conditions for the safety value to be sound, complete, or have depth on the safe set. We also show that for any value that is the fixed point of a stationary \\(\gamma\\)-contraction, two states whose trajectories have identical safety margins for \\(T\\) steps can be separated by more than \\(\delta\\) only if \\(T \ln(1/\gamma) < \ln(R/\delta)\\), where \\(R\\) bounds the range of the values. We formalize our results as a trilemma: a value can have at most two of soundness on every system, depth on the safe set, and a stationary contractive backup. We interpret existing methods through the trilemma by identifying the property each loses or how it can circumvent the trilemma by dropping a hypothesis.
