# Quota

Quota tracks usage and allowances across accounts from multiple providers.

## Language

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
