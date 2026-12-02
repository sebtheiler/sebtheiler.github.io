+++
title = "Safe Multi-Agent Learning at MIT Lincoln Laboratory"
author = ["Sebastian Theiler"]
date = 2026-08-30
lastmod = 2026-12-02T11:31:07-06:00
tags = ["robotics", "reinforcement-learning", "multi-agent", "computer-vision"]
draft = false
weight = 1
cover = "/projects/mitll/gz-hvt-defense-overhead.jpg"
+++

I spent my summer at MIT Lincoln Laboratory in Group 36 under the mentorship of Matthew Cleaveland, working on learned safe multi-agent control for autonomous unmanned vehicles when agents have neither full state information nor reliable communication.

I spent my junior summer at MIT Lincoln Laboratory in Group 36 under the mentorship of Matthew Cleaveland, working on learned safe multi-agent control for autonomous unmanned vehicles when agents have neither full state information nor reliable communication.

I was hired to develop a pose estimation system to estimate the relative 3D position and orientation of a drone while running in real-time from another drone with just a monocular camera. I used keypoint detection and PnP-RANSAC to produce a raw pose estimate, which was then filtered with a Kalman Filter. The pipeline is generic, so I extended it to learn class-specific keypoints to estimate the relative pose of other types of vehicles.

Because the produced pose is in coordinates relative to the observer, it was natural to extend the safe multi-agent reinforcement learning algorithm the team was using, [DGPPO](https://mit-realm.github.io/dgppo/), to work with purely local observations, including limited FoV. This would enable operation in GPS-denied environments where absolute localization is unreliable. I then implemented an adversarial reinforcement learning system using Policy-Space Response Oracles (and some extensions, including P2SRO and SP-PSRO) to train two opposing teams of drone swarms to coordinate to attack and defend a high-value target. My PSRO implementation used DGPPO as a best-response oracle to subject each team to safety constraints.
This culminated in a simulated maritime engagement, with defenders using vision estimates to prevent attackers from reaching the HVT.

One of the stated limitations of DGPPO is that it requires an additional rollout per update step to train the discrete-time control barrier function (DCBF). I proved that naively avoiding the second rollout by training DGPPO directly on stochastic data would converge to a value function that did not satisfy the safety proof. Instead, the certificate can be learned off-policy from existing data as an action-value function, replacing the additional rollout with a forward pass of the policy. During this time, I also became interested in the role of discounting future safety values in learning and certifying the DCBF, which lead to my M.S. thesis.

I'm incredibly appreciative of my mentors and teammates Matthew Cleaveland, Peter Crowley-Dolen, and Brendan Long for their support during my time at Lincoln.

{{< figure src="/projects/mitll/drone-pose-estimation.jpg" caption="<span class=\"figure-number\">Figure 1: </span>Estimating the relative 3D position and orientation of a drone mid-flight." >}}

{{< figure src="/projects/mitll/dgppo-adversarial-fov.jpg" caption="<span class=\"figure-number\">Figure 2: </span>Attackers and defenders jointly trained using PSRO, an iterative game-solving method, to battle over a high-value target while avoiding collisions with teammates." >}}

{{< figure src="/projects/mitll/gz-hvt-defense-overhead.jpg" caption="<span class=\"figure-number\">Figure 3: </span>Overhead view of a simulated maritime engagement between surface vessels and drones." >}}

{{< figure src="/projects/mitll/gz-hvt-defense-pov.jpg" caption="<span class=\"figure-number\">Figure 4: </span>First person view of a drone defending the HVT." >}}
