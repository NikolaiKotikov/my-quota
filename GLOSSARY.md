# Quota

Quota tracks usage and allowances across accounts from multiple providers.

## Accounts

**Provider**

A service that reports usage for one or more accounts. Quota supports Codex and Cursor.

**Account**

A connection to one **Provider** that Quota tracks separately. Two accounts with the same provider can have different allowances and refresh schedules.

**Pinned Account**

An **Account** selected for the dashboard. Hiding a provider's section keeps its accounts pinned. Unpinning an account pauses its **Auto Refresh**.

## Usage and limits

**Quota Window**

The period over which a provider measures use of an allowance. A window can have a known duration or reset time even when usage is unknown.

**Usage Metric**

A single measure of an account’s usage or allowance for a specific resource and, where applicable, a **Quota Window**. The five-hour and weekly limits on the same account are separate metrics.

**Used**

The amount or share of an allowance already consumed for a **Usage Metric**.

**Remaining**

The amount or share of an allowance still available for a **Usage Metric**.

**Unknown Usage**

The available data for a **Usage Metric** establishes neither consumption nor the amount left. A limit alone leaves usage unknown, while a reported zero is a measurement.

**Included**

The provider explicitly identifies the allowance for a **Usage Metric** as unlimited on the account’s plan.

**Disabled**

The provider explicitly marks the feature associated with a **Usage Metric** as turned off for the account.

## Refresh

**Usage Refresh**

A request to a **Provider** for the latest usage of an **Account**. Reading a saved measurement leaves its timestamp unchanged.

**Auto Refresh**

Periodic **Usage Refresh** at an interval chosen for an account. A **Pinned Account** can also refresh once at startup with **Auto Refresh** turned off.
