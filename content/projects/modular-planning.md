+++
title = "Certified Planning for Chain-Style Modular Robots"
author = ["Sebastian Theiler"]
date = 2026-12-01
layout = "paper"
lastmod = 2026-12-02T10:52:01-06:00
tags = ["robotics", "planning", "modular-robotics", "paper"]
draft = false
weight = -1
cover = "/projects/modular-planning/cover.jpg"
affiliation = "Washington University in St. Louis"
abstract_heading = "Overview"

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

# size: "headline" (centered, full row), "wide" (full row), or omit (grid cell). caption is optional.
[[media]]
src = "/projects/modular-planning/rm_11.mp4"
size = "headline"
caption = "Shaded red areas are holes in the floor that short chains may fall into."

[[media]]
src = "/projects/modular-planning/lg_17.mp4"

[[media]]
src = "/projects/modular-planning/rm_03.mp4"

[[media]]
src = "/projects/modular-planning/dg_05.mp4"
size = "wide"
+++

Modular robots, such as [SMORES-EP](https://www.modlabupenn.org/smores-ep/), can dock together to form new shapes. Most previous research has focused on reconfiguration between two given shapes; we study which shapes to reconfigure into. To simplify the problem, we focus on 2D environments with walls and holes in the floor, which restricts the useful class of robots to chains, which can dock in rigid lines. Longer chains are able to bridge across holes, but fit around fewer corners. The planner divides the floor into regions separated by holes. It counts how many modules are in each region and composes plans from atomic motion segments that are each certified against falls and collisions to guarantee that the produced plan is executable.
