# RefundFlow

Cognitive process automation for refund requests, designed for IBM watsonx.

> **Fictional demo data.** The company, customers, orders and policy are invented for this project. No real payments are made.

A small e-commerce company handles refund requests by hand. RefundFlow is designed to automate the repetitive steps, use AI to read requests and draft replies, and leave every decision to a person.

## Status

Design stage. Nothing described in the design documents is running yet.

## Design

- [Process maps](docs/process-maps.md): how refunds work today and how they will work
- [Architecture](docs/architecture.md): which IBM service does what, safety controls, and fallbacks
- [IBM Cloud setup](docs/ibm-setup.md): accounts, plans and environment variables

## Principles

- Rules in code check the policy. The language model only recommends.
- A person approves or rejects every case.
- Each AI suggestion and human decision is logged.
- This README will state which IBM services the demo actually uses.
