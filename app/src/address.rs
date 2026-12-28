//! Which addresses the app connects to.
use std::net::IpAddr;
use url::{Host, Url};

/// The address a person typed or pasted, ready to open. A sign-in link keeps the part after the #.
pub fn parse(raw: &str) -> Result<Url, String> {
    let raw = raw.trim();
    let whole = if raw.contains("://") {
        raw.to_string()
    } else if raw.starts_with("127.") || raw.starts_with("localhost") || raw.starts_with("[::1]") {
        format!("http://{raw}")
    } else {
        format!("https://{raw}")
    };
    let mut url = Url::parse(&whole).map_err(|_| "That isn't an address.".to_string())?;
    if !matches!(url.scheme(), "http" | "https") || url.host().is_none() || !url.username().is_empty() {
        return Err("That isn't a web address.".into());
    }
    if url.scheme() == "http" && !is_private_line(&url) {
        return Err("That address isn't encrypted, so others could read your sign-in key. Use https://, for example with Tailscale.".into());
    }
    url.set_path("/");
    url.set_query(None);
    Ok(url)
}

/// Nobody can listen in on this computer itself, or on Tailscale's own addresses.
fn is_private_line(url: &Url) -> bool {
    match url.host() {
        Some(Host::Domain(name)) => name == "localhost",
        Some(Host::Ipv4(ip)) => ip.is_loopback() || (ip.octets()[0] == 100 && (64..128).contains(&ip.octets()[1])),
        Some(Host::Ipv6(ip)) => IpAddr::V6(ip).is_loopback(),
        None => false,
    }
}

/// The server's address without anything after it.
pub fn origin(url: &Url) -> String {
    url.origin().ascii_serialization()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_sign_in_links_and_adds_https() {
        assert_eq!(parse("box.net.ts.net").unwrap().as_str(), "https://box.net.ts.net/");
        assert_eq!(parse(" http://127.0.0.1:7777/#join=roam_1 ").unwrap().as_str(), "http://127.0.0.1:7777/#join=roam_1");
        assert_eq!(parse("localhost:7777").unwrap().as_str(), "http://localhost:7777/");
        assert_eq!(origin(&parse("https://a.b:8443/x?y#z").unwrap()), "https://a.b:8443");
    }

    #[test]
    fn refuses_open_lines_and_odd_addresses() {
        for bad in ["http://example.com", "http://192.168.1.5:7777", "http://100.1.1.1", "file:///etc/passwd", "javascript://x/%0aalert(1)", "https://user@evil.com", "", "http://localhost.evil.com"] {
            assert!(parse(bad).is_err(), "{bad}");
        }
        assert!(parse("http://100.100.1.1:7777").is_ok());
    }
}
