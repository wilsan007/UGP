"""Le corps JSON d'une requête est toujours un objet : `request.data.get(…)` ne peut pas échouer."""
from rest_framework.exceptions import ParseError
from rest_framework.parsers import JSONParser


class ObjetJSON(JSONParser):
    def parse(self, stream, media_type=None, parser_context=None):
        corps = super().parse(stream, media_type, parser_context)
        if not isinstance(corps, dict):
            raise ParseError("Un objet JSON est attendu.")
        return corps
