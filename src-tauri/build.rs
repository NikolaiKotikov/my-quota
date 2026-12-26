fn main() {
    println!("cargo:rerun-if-changed=icons");
    println!("cargo:rerun-if-env-changed=QUOTA_BUILD_INFO");
    tauri_build::build();
}
