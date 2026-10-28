"""Indian rupee formatting (lakh/crore digit grouping: 12,34,567.00)."""


def format_inr(amount, decimals: int = 2) -> str:
    try:
        value = float(amount)
    except (TypeError, ValueError):
        return "N/A"
    sign = "-" if value < 0 else ""
    whole, _, fraction = f"{abs(value):.{decimals}f}".partition(".")
    if len(whole) > 3:
        head, tail = whole[:-3], whole[-3:]
        groups = []
        while len(head) > 2:
            groups.insert(0, head[-2:])
            head = head[:-2]
        if head:
            groups.insert(0, head)
        whole = ",".join(groups + [tail])
    return f"{sign}₹{whole}" + (f".{fraction}" if decimals else "")
