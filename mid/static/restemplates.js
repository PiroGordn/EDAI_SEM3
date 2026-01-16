// Templates list:
// thumbnail: online image
// file: local pdf in /static/templates/

const templates = [
    {
        name: "Modern Blue Resume",
        thumbnail: "https://i.imgur.com/2d8OaKP.png",
        file: "/static/templates/template1.pdf"
    },
    {
        name: "Simple Professional",
        thumbnail: "https://i.imgur.com/oE5h0rE.png",
        file: "/static/templates/template2.pdf"
    },
    {
        name: "Minimal Clean Resume",
        thumbnail: "https://i.imgur.com/WDlKbs3.png",
        file: "/static/templates/template3.pdf"
    }
];

window.onload = () => {
    const container = document.getElementById("templateGallery");

    templates.forEach(t => {
        const card = document.createElement("div");
        card.className = "template-card";

        card.innerHTML = `
            <img src="${t.thumbnail}" alt="${t.name}">
            <h3>${t.name}</h3>
            <button class="download-btn" onclick="downloadTemplate('${t.file}')">
                Download PDF
            </button>
        `;

        container.appendChild(card);
    });
};

function downloadTemplate(file) {
    const link = document.createElement("a");
    link.href = file;
    link.download = file.split("/").pop();
    link.click();
}

function openPreview(pdfPath) {
    window.open(pdfPath, "_blank");
}

document.addEventListener("DOMContentLoaded", () => {
    const searchInput = document.getElementById("searchInput");

    searchInput.addEventListener("input", () => {
        const term = searchInput.value.toLowerCase();
        const cards = document.querySelectorAll(".template-card");

        cards.forEach(card => {
            const title = card.dataset.title.toLowerCase();
            card.style.display = title.includes(term) ? "block" : "none";
        });
    });
});
